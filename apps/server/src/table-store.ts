import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { transaction } from './database.ts';
import { authenticate } from './auth.ts';
import { ensure } from './errors.ts';
import { cancelTransfers, CONNECTION_LEASE_MS, finishSeats, lockLiveTable, requireConnection, tableEvent } from './table-state.ts';
import type { CommandAck, LiveCommand } from './live-contracts.ts';

function canonical(value:unknown):string {
  if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;
  if(value && typeof value==='object')return `{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  return JSON.stringify(value);
}
export class TableStore {
  readonly pool:Pool;readonly clock:()=>number;
  constructor(pool:Pool,clock:()=>number=Date.now){this.pool=pool;this.clock=clock;}

  async connect(token:string,connectionId:string):Promise<{userId:string;previousConnectionId:string|null}> {
    return transaction(this.pool,async client=>{
      const table=await lockLiveTable(client),now=this.clock(),user=await authenticate(client,token,now,true);
      const old=(await client.query<{connection_id:string}>('SELECT connection_id FROM live_connections WHERE user_id=$1',[user.id])).rows[0];
      await client.query(`INSERT INTO live_connections(user_id,session_id,connection_id,lease_until) VALUES($1,$2,$3,$4)
        ON CONFLICT(user_id) DO UPDATE SET session_id=excluded.session_id,connection_id=excluded.connection_id,lease_until=excluded.lease_until`,[user.id,user.sessionId,connectionId,new Date(now+CONNECTION_LEASE_MS)]);
      const seated=(await client.query('SELECT 1 FROM seats WHERE user_id=$1',[user.id])).rowCount;
      if(seated){if(table.state==='IDLE')await client.query('UPDATE seats SET ready=false WHERE user_id=$1',[user.id]);await tableEvent(client);}
      return {userId:user.id,previousConnectionId:old?.connection_id??null};
    });
  }
  async disconnect(connectionId:string):Promise<void> {
    await transaction(this.pool,async client=>{
      const table=await lockLiveTable(client);
      const removed=(await client.query<{user_id:string}>('DELETE FROM live_connections WHERE connection_id=$1 RETURNING user_id',[connectionId])).rows[0];
      if(!removed)return; // A newer socket may already own the account.
      const seat=(await client.query('SELECT 1 FROM seats WHERE user_id=$1',[removed.user_id])).rowCount;
      if(!seat)return;
      if(table.state==='IDLE') {
        await client.query('DELETE FROM seats WHERE user_id=$1',[removed.user_id]);
        await client.query('UPDATE game_table SET dealer_user_id=NULL WHERE id=1 AND dealer_user_id=$1',[removed.user_id]);
      }
      await tableEvent(client,table.state==='IDLE');
    });
  }
  async renew(token:string,connectionId:string):Promise<void> {
    await transaction(this.pool,async client=>{
      await lockLiveTable(client);const now=this.clock(),user=await authenticate(client,token,now,true);
      const updated=await client.query('UPDATE live_connections SET lease_until=$4 WHERE user_id=$1 AND session_id=$2 AND connection_id=$3',[user.id,user.sessionId,connectionId,new Date(now+CONNECTION_LEASE_MS)]);
      ensure(updated.rowCount===1,'CONTROL_REVOKED',403);
    });
  }
  async sweep():Promise<boolean> {
    return transaction(this.pool,async client=>{
      const table=await lockLiveTable(client),now=this.clock();
      const removed=await client.query(`DELETE FROM live_connections c WHERE c.lease_until<=$1 OR NOT EXISTS(
        SELECT 1 FROM sessions s WHERE s.id=c.session_id AND s.revoked_at IS NULL AND s.expires_at>$1) RETURNING user_id`,[new Date(now)]);
      if(!removed.rowCount)return false;
      if(table.state==='IDLE')await finishSeats(client,now);
      await tableEvent(client,table.state==='IDLE');return true;
    });
  }
  async resetConnections():Promise<void> {
    await transaction(this.pool,async client=>{
      const table=await lockLiveTable(client);
      await client.query('DELETE FROM live_connections');
      if(table.state==='IDLE')await finishSeats(client,this.clock());
      await cancelTransfers(client);await tableEvent(client);
    });
  }

  async execute(token:string,connectionId:string,command:LiveCommand):Promise<CommandAck> {
    return transaction(this.pool,async client=>{
      const table=await lockLiveTable(client),now=this.clock(),actor=await authenticate(client,token,now,true);
      await requireConnection(client,actor.id,actor.sessionId,connectionId,now);
      const hash=createHash('sha256').update(canonical(command)).digest('hex');
      const old=(await client.query<{payload_hash:string;response:CommandAck}>('SELECT payload_hash,response FROM command_receipts WHERE actor_key=$1 AND command_id=$2',[actor.id,command.commandId])).rows[0];
      if(old){ensure(old.payload_hash===hash,'IDEMPOTENCY_CONFLICT');return old.response;}
      ensure(table.version===command.expectedTableVersion,'STALE_STATE');
      ensure(table.state==='IDLE' || command.type==='LEAVE_TABLE','ROUND_IN_PROGRESS');
      ensure(table.state!=='RECOVERING','TABLE_RECOVERING');
      const seat=(await client.query<{wager:number|null;ready:boolean}>('SELECT wager,ready FROM seats WHERE user_id=$1',[actor.id])).rows[0];
      let rosterChanged=false,result:unknown=undefined;
      if(command.type==='JOIN_TABLE') {
        ensure(!seat,'ALREADY_SEATED');
        ensure(Number((await client.query('SELECT count(*) n FROM seats')).rows[0].n)<8,'TABLE_FULL');
        ensure(!(await client.query('SELECT 1 FROM seats WHERE seat_index=$1',[command.payload.seatIndex])).rowCount,'SEAT_TAKEN');
        await client.query('INSERT INTO seats(user_id,seat_index) VALUES($1,$2)',[actor.id,command.payload.seatIndex]);rosterChanged=true;
      } else {
        ensure(seat,'NOT_SEATED');
        switch(command.type) {
          case 'LEAVE_TABLE':
            if(table.state==='PLAYING')await client.query('UPDATE seats SET leave_after_round=true,ready=false WHERE user_id=$1',[actor.id]);
            else {
              await client.query('DELETE FROM seats WHERE user_id=$1',[actor.id]);
              await client.query('UPDATE game_table SET dealer_user_id=NULL WHERE id=1 AND dealer_user_id=$1',[actor.id]);rosterChanged=true;
            }
            break;
          case 'SET_WAGER':
            ensure(table.dealer_user_id!==actor.id,'DEALER_CANNOT_WAGER');
            await client.query('UPDATE seats SET wager=$2,ready=false WHERE user_id=$1',[actor.id,command.payload.amount]);break;
          case 'SET_READY':
            ensure(table.dealer_user_id!==actor.id,'DEALER_CANNOT_READY');
            ensure(!command.payload.ready || seat.wager!==null,'INVALID_WAGER');
            await client.query('UPDATE seats SET ready=$2 WHERE user_id=$1',[actor.id,command.payload.ready]);break;
          case 'CLAIM_DEALER':
            ensure(table.dealer_user_id===null,'DEALER_ALREADY_ASSIGNED');
            await client.query('UPDATE game_table SET dealer_user_id=$1 WHERE id=1',[actor.id]);
            await client.query('UPDATE seats SET ready=false');rosterChanged=true;break;
          case 'REQUEST_DEALER':
            ensure(table.dealer_user_id && table.dealer_user_id!==actor.id,'INVALID_TRANSFER');
            ensure(!(await client.query("SELECT 1 FROM dealer_transfers WHERE to_user_id=$1 AND status IN ('REQUESTED','APPROVED')",[actor.id])).rowCount,'TRANSFER_PENDING');
            {const id=randomUUID();await client.query("INSERT INTO dealer_transfers(id,from_user_id,to_user_id,roster_version,status) VALUES($1,$2,$3,$4,'REQUESTED')",[id,table.dealer_user_id,actor.id,table.roster_version]);result={transferId:id};}break;
          case 'APPROVE_DEALER_TRANSFER':case 'ACCEPT_DEALER_TRANSFER':case 'CANCEL_DEALER_TRANSFER': {
            const transfer=(await client.query<{from_user_id:string;to_user_id:string;roster_version:string;status:string}>('SELECT * FROM dealer_transfers WHERE id=$1 FOR UPDATE',[command.payload.transferId])).rows[0];
            ensure(transfer && ['REQUESTED','APPROVED'].includes(transfer.status) && transfer.roster_version===table.roster_version && transfer.from_user_id===table.dealer_user_id,'INVALID_TRANSFER');
            ensure((await client.query('SELECT 1 FROM seats WHERE user_id=$1',[transfer.to_user_id])).rowCount===1,'INVALID_TRANSFER');
            if(command.type==='CANCEL_DEALER_TRANSFER') {
              ensure(actor.id===transfer.from_user_id || actor.id===transfer.to_user_id,'FORBIDDEN',403);
              await client.query("UPDATE dealer_transfers SET status='CANCELLED' WHERE id=$1",[command.payload.transferId]);
            } else if(command.type==='APPROVE_DEALER_TRANSFER') {
              ensure(actor.id===transfer.from_user_id,'DEALER_REQUIRED',403);ensure(transfer.status==='REQUESTED','INVALID_TRANSFER');
              await client.query("UPDATE dealer_transfers SET status='APPROVED' WHERE id=$1",[command.payload.transferId]);
            } else {
              ensure(actor.id===transfer.to_user_id,'FORBIDDEN',403);ensure(transfer.status==='APPROVED','INVALID_TRANSFER');
              await client.query('UPDATE game_table SET dealer_user_id=$1 WHERE id=1',[actor.id]);
              await client.query('UPDATE seats SET ready=false');
              await client.query("UPDATE dealer_transfers SET status='ACCEPTED' WHERE id=$1",[command.payload.transferId]);rosterChanged=true;
            }
            break;
          }
          default:ensure(false,'INVALID_INPUT',400);
        }
      }
      const tableVersion=await tableEvent(client,rosterChanged);
      const response:CommandAck={commandId:command.commandId,ok:true,tableVersion,...(result===undefined?{}:{result})};
      await client.query('INSERT INTO command_receipts(actor_key,command_id,payload_hash,response) VALUES($1,$2,$3,$4)',[actor.id,command.commandId,hash,JSON.stringify(response)]);
      return response;
    });
  }
}
