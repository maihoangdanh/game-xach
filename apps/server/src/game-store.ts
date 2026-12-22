import { createHash, randomUUID } from 'node:crypto';
import { reduceRound, startRound, RuleError } from '@xi-dach/game-engine';
import type { Card, PlayerCommand, PlayerSetup, RoundAction, RoundResult, RoundState } from '@xi-dach/game-engine';
import { createShuffledDeck } from '@xi-dach/game-engine/node';
import type { Pool, PoolClient } from 'pg';
import { authenticate } from './auth.ts';
import { transaction } from './database.ts';
import { ensure, ServiceError } from './errors.ts';
import { postLedger } from './ledger.ts';
import { cancelTransfers, finishSeats, requireConnection } from './table-state.ts';

interface TableRow { state: string; version: string; current_period_id: string; active_round_id: string | null }
interface RoundRow { id: string; phase: string; version: number; period_id: string; state_private: RoundState }
export interface StoredReply { roundId: string; version: number; phase: string; changed: boolean; error: string | null; tableVersion?:string }
export type StoredCommand = Omit<PlayerCommand,'actorUserId'> & { commandId: string; playerUserId?: string; turnId?: string; expectedTableVersion?:string };
export interface StartCommand { commandId: string; expectedTableVersion: string; players: PlayerSetup[] }
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([key,v]) => `${JSON.stringify(key)}:${canonical(v)}`).join(',')}}`;
  return JSON.stringify(value);
}
function payloadHash(value: unknown) { return createHash('sha256').update(canonical(value)).digest('hex'); }
function validateCommandId(id: string) { ensure(typeof id === 'string' && /^[a-zA-Z0-9:_-]{1,128}$/.test(id),'INVALID_INPUT',400); }
async function lockTable(client: PoolClient): Promise<TableRow> {
  const table = (await client.query<TableRow>('SELECT state,version,current_period_id,active_round_id FROM game_table WHERE id=1 FOR UPDATE')).rows[0];
  ensure(table,'DATABASE_NOT_INITIALIZED',503);
  await client.query('SELECT id FROM periods WHERE id=$1 FOR UPDATE',[table.current_period_id]);
  return table;
}
async function receipt(client: PoolClient, actor: string, id: string, hash: string): Promise<StoredReply | null> {
  const row = (await client.query<{payload_hash: string; response: StoredReply}>('SELECT payload_hash,response FROM command_receipts WHERE actor_key=$1 AND command_id=$2',[actor,id])).rows[0];
  if (!row) return null;
  ensure(row.payload_hash === hash,'IDEMPOTENCY_CONFLICT');
  return row.response;
}
async function saveReceipt(client: PoolClient, actor: string, id: string, hash: string, response: StoredReply): Promise<StoredReply> {
  await client.query('INSERT INTO command_receipts(actor_key,command_id,payload_hash,response) VALUES($1,$2,$3,$4)',[actor,id,hash,JSON.stringify(response)]);
  return response;
}

export class GameStore {
  readonly pool: Pool;
  readonly clock: () => number;
  private readonly deckFactory: () => Card[];
  constructor(pool: Pool, options: { clock?: () => number; deckFactory?: () => Card[] } = {}) {
    this.pool = pool; this.clock = options.clock ?? Date.now; this.deckFactory = options.deckFactory ?? createShuffledDeck;
  }

  /** Internal table-controller entry point: phase 4 must validate seats/ready before calling. No HTTP route accepts this input. */
  async startTrustedRound(token: string, command: StartCommand): Promise<StoredReply> {
    return this.startInternal(token,command);
  }
  async startSeatedRound(token:string,command:Omit<StartCommand,'players'>,connectionId:string):Promise<StoredReply> {
    return this.startInternal(token,command,connectionId);
  }
  private async startInternal(token:string,command:Omit<StartCommand,'players'> & {players?:PlayerSetup[]},connectionId?:string):Promise<StoredReply> {
    validateCommandId(command.commandId);
    return transaction(this.pool,async client => {
      const table = await lockTable(client), now = this.clock();
      const actor = await authenticate(client,token,now,true);
      if(connectionId)await requireConnection(client,actor.id,actor.sessionId,connectionId,now);
      const hash = payloadHash({ type: 'START', ...command });
      const old = await receipt(client,actor.id,command.commandId,hash);
      if (old) return old;
      ensure(table.state === 'IDLE','ROUND_IN_PROGRESS');
      ensure(table.version === command.expectedTableVersion,'STALE_STATE');
      let players=command.players;
      if(connectionId) {
        const dealer=(await client.query<{dealer_user_id:string|null}>('SELECT dealer_user_id FROM game_table WHERE id=1')).rows[0]!;
        ensure(dealer.dealer_user_id===actor.id,'DEALER_REQUIRED',403);
        const seats=await client.query<{user_id:string;seat_index:number;wager:number|null;ready:boolean;online:boolean}>(`SELECT seats.*,EXISTS(
          SELECT 1 FROM live_connections c JOIN sessions s ON s.id=c.session_id WHERE c.user_id=seats.user_id AND c.lease_until>$1 AND s.revoked_at IS NULL AND s.expires_at>$1) AS online
          FROM seats ORDER BY seat_index`,[new Date(now)]);
        ensure(seats.rows.length>=2,'NOT_ENOUGH_PLAYERS');
        ensure(seats.rows.every(s=>s.online && (s.user_id===actor.id || (s.ready && s.wager!==null))),'NOT_READY');
        players=seats.rows.map(s=>({userId:s.user_id,seat:s.seat_index,wager:s.user_id===actor.id?null:s.wager}));
      }
      ensure(players,'INVALID_INPUT',400);
      const users = await client.query<{id: string; username: string; display_name: string}>('SELECT id,username,display_name FROM users WHERE id=ANY($1::uuid[])',[players.map(p => p.userId)]);
      ensure(users.rowCount === players.length,'INVALID_INPUT',400);
      let state: RoundState;
      try { state = startRound({ id: randomUUID(), dealerUserId: actor.id, players, deck: this.deckFactory(), now }); }
      catch (error) { if (error instanceof RuleError) throw new ServiceError(error.code,400); throw error; }
      await client.query('INSERT INTO rounds(id,period_id,rule_version,dealer_user_id,phase,version,state_private,started_at,ended_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[state.id,table.current_period_id,state.ruleVersion,state.dealerUserId,state.phase,state.version,JSON.stringify(state),new Date(now),state.endedAt === null ? null : new Date(state.endedAt)]);
      for (const p of state.players) {
        const user = users.rows.find(u => u.id === p.userId)!;
        await client.query('INSERT INTO round_participants(round_id,user_id,seat,role,wager,name_snapshot) VALUES($1,$2,$3,$4,$5,$6)',[state.id,p.userId,p.seat,p.role,p.wager,JSON.stringify({username:user.username,displayName:user.display_name})]);
      }
      await this.persist(client,table.current_period_id,null,state,command.commandId);
      await cancelTransfers(client);
      const tableVersion=(await client.query<{version:string}>('SELECT version FROM game_table WHERE id=1')).rows[0]!.version;
      return saveReceipt(client,actor.id,command.commandId,hash,{ roundId: state.id,version:state.version,phase:state.phase,error:null,changed:true,tableVersion });
    });
  }

  async apply(token: string, command: StoredCommand,connectionId?:string): Promise<StoredReply> {
    validateCommandId(command.commandId);
    ensure(['HIT','STAND','INSPECT'].includes(command.type),'INVALID_INPUT',400);
    return transaction(this.pool,async client => {
      const table = await lockTable(client), now = this.clock();
      const actor = await authenticate(client,token,now,true);
      if(connectionId)await requireConnection(client,actor.id,actor.sessionId,connectionId,now);
      const hash = payloadHash(command), old = await receipt(client,actor.id,command.commandId,hash);
      if (old) return old;
      ensure(table.state === 'PLAYING' && table.active_round_id === command.roundId,'ROUND_MISMATCH');
      if(connectionId) {
        const seat=(await client.query<{leave_after_round:boolean}>('SELECT leave_after_round FROM seats WHERE user_id=$1',[actor.id])).rows[0];
        ensure(seat && !seat.leave_after_round,'LEFT_ROUND',403);
      }
      const row = await this.lockRound(client,command.roundId);
      // Deadline wins over stale client versions, matching the engine contract.
      if(command.expectedTableVersion!==undefined && (!row.state_private.turn || now<row.state_private.turn.deadlineAt))ensure(table.version===command.expectedTableVersion,'STALE_STATE');
      const action: PlayerCommand = command.type === 'INSPECT'
        ? {type:'INSPECT',roundId:command.roundId,expectedVersion:command.expectedVersion,actorUserId:actor.id,playerUserId:command.playerUserId ?? ''}
        : {type:command.type,roundId:command.roundId,expectedVersion:command.expectedVersion,actorUserId:actor.id,turnId:command.turnId ?? ''};
      const result = reduceRound(row.state_private,action,now);
      if (result.changed) await this.persist(client,row.period_id,row.state_private,result.state,command.commandId);
      const tableVersion=(await client.query<{version:string}>('SELECT version FROM game_table WHERE id=1')).rows[0]!.version;
      return saveReceipt(client,actor.id,command.commandId,hash,{ roundId:row.id,version:result.state.version,phase:result.state.phase,changed:result.changed,error:result.error,tableVersion });
    });
  }

  /** Server timer only. Old callbacks are harmless; no network endpoint exposes this method. */
  async timeout(roundId: string, turnId: string): Promise<StoredReply | null> {
    return transaction(this.pool,async client => {
      const table = await lockTable(client);
      if (table.active_round_id !== roundId || table.state !== 'PLAYING') return null;
      const row = await this.lockRound(client,roundId);
      const result = reduceRound(row.state_private,{type:'TIMEOUT',roundId,turnId},this.clock());
      if (result.changed) await this.persist(client,row.period_id,row.state_private,result.state,null);
      return {roundId,version:result.state.version,phase:result.state.phase,changed:result.changed,error:result.error};
    });
  }

  private async lockRound(client: PoolClient, id: string): Promise<RoundRow> {
    const row = (await client.query<RoundRow>('SELECT id,phase,version,period_id,state_private FROM rounds WHERE id=$1 FOR UPDATE',[id])).rows[0];
    ensure(row,'ROUND_NOT_FOUND',404);
    return row;
  }

  private async persist(client: PoolClient, periodId: string, before: RoundState | null, state: RoundState, commandId: string | null): Promise<void> {
    // Hold all accounts in stable order before any settlement in this transition.
    await client.query('SELECT user_id FROM accounts WHERE user_id=ANY($1::uuid[]) ORDER BY user_id FOR UPDATE',[state.players.map(p => p.userId)]);
    for (const result of state.results.slice(before?.results.length ?? 0)) {
      const id = randomUUID();
      await client.query('INSERT INTO round_results(id,round_id,player_user_id,dealer_user_id,wager,outcome,reason_code,private_snapshot,settled_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,state.id,result.playerUserId,result.dealerUserId,result.wager,result.outcome,result.reason,JSON.stringify(result),new Date(result.settledAt)]);
      if (result.playerDelta !== 0) await postLedger(client,{periodId,resultId:id,entries:[{userId:result.playerUserId,delta:BigInt(result.playerDelta)},{userId:result.dealerUserId,delta:BigInt(result.dealerDelta)}]});
    }
    for (const action of state.log.slice(before?.log.length ?? 0)) {
      await client.query('INSERT INTO round_actions(round_id,sequence,command_id,kind,source,private_payload,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[state.id,action.sequence,commandId,action.type,action.source,JSON.stringify(action),new Date(action.at)]);
    }
    if (before?.turn && before.turn.id !== state.turn?.id) await client.query('UPDATE turns SET closed_at=$2 WHERE id=$1',[before.turn.id,new Date(state.updatedAt)]);
    if (state.turn && state.turn.id !== before?.turn?.id) await client.query('INSERT INTO turns(id,round_id,user_id,opened_at,deadline_at) VALUES($1,$2,$3,$4,$5)',[state.turn.id,state.id,state.turn.userId,new Date(state.turn.openedAt),new Date(state.turn.deadlineAt)]);
    await client.query('UPDATE rounds SET phase=$2,version=$3,state_private=$4,ended_at=$5 WHERE id=$1',[state.id,state.phase,state.version,JSON.stringify(state),state.endedAt === null ? null : new Date(state.endedAt)]);
    await client.query('UPDATE game_table SET state=$1,active_round_id=$2,dealer_user_id=$3,version=version+1 WHERE id=1',[state.phase === 'COMPLETED' ? 'IDLE' : 'PLAYING',state.phase === 'COMPLETED' ? null : state.id,state.dealerUserId]);
    if(state.phase==='COMPLETED') {
      await client.query('UPDATE game_table SET last_round_id=$1 WHERE id=1',[state.id]);
      await finishSeats(client,state.updatedAt);
    }
    await client.query('INSERT INTO outbox_events(id,aggregate_id,version,type,private_payload) VALUES($1,$2,$3,$4,$5)',[randomUUID(),state.id,state.version,'ROUND_UPDATED',JSON.stringify({roundId:state.id,version:state.version})]);
  }

  /** Trusted deployment/recovery operation; compensation never rewrites history. */
  async abort(roundId: string, reason: string): Promise<void> {
    ensure(typeof reason === 'string' && reason.length > 0 && reason.length <= 200,'INVALID_INPUT',400);
    await transaction(this.pool,async client => {
      const table = await lockTable(client), row = await this.lockRound(client,roundId);
      if (row.phase === 'ABORTED') return;
      ensure(table.active_round_id === roundId && row.phase !== 'COMPLETED','ROUND_NOT_ACTIVE');
      await this.abortLocked(client,row,reason);
    });
  }
  private async abortLocked(client: PoolClient, row: RoundRow, reason: string): Promise<void> {
    const participants = await client.query<{user_id:string}>('SELECT user_id FROM round_participants WHERE round_id=$1',[row.id]);
    await client.query('SELECT user_id FROM accounts WHERE user_id=ANY($1::uuid[]) ORDER BY user_id FOR UPDATE',[participants.rows.map(p=>p.user_id)]);
    const transactions = await client.query<{id:string}>(`SELECT t.id FROM ledger_transactions t JOIN round_results r ON r.id=t.round_result_id
      WHERE r.round_id=$1 AND NOT EXISTS(SELECT 1 FROM ledger_transactions rev WHERE rev.reverses_transaction_id=t.id) ORDER BY t.id`,[row.id]);
    for (const tx of transactions.rows) {
      const entries = await client.query<{user_id:string;delta:string}>('SELECT user_id,delta FROM ledger_entries WHERE transaction_id=$1',[tx.id]);
      await postLedger(client,{periodId:row.period_id,reversesId:tx.id,entries:entries.rows.map(e=>({userId:e.user_id,delta:-BigInt(e.delta)}))});
    }
    const now = new Date(this.clock());
    await client.query("UPDATE rounds SET phase='ABORTED',version=version+1,abort_reason=$2,ended_at=$3 WHERE id=$1",[row.id,reason,now]);
    await client.query('UPDATE turns SET closed_at=$2 WHERE round_id=$1 AND closed_at IS NULL',[row.id,now]);
    await client.query("UPDATE game_table SET state='IDLE',active_round_id=NULL,version=version+1 WHERE id=1");
    await client.query('UPDATE game_table SET last_round_id=$1 WHERE id=1',[row.id]);
    await finishSeats(client,this.clock());
    await client.query('INSERT INTO outbox_events(id,aggregate_id,version,type,private_payload) VALUES($1,$2,$3,$4,$5)',[randomUUID(),row.id,row.version+1,'ROUND_ABORTED',JSON.stringify({roundId:row.id})]);
  }

  /** Replay persisted log against engine; invalid snapshots are compensated, not guessed. */
  async recover(): Promise<'IDLE' | 'RESTORED' | 'TIMED_OUT' | 'ABORTED'> {
    return transaction(this.pool,async client => {
      const table = await lockTable(client);
      if (!table.active_round_id) return 'IDLE';
      const row = await this.lockRound(client,table.active_round_id);
      // Keep database I/O outside replay validation: operational errors must not abort a healthy round.
      const recorded = await client.query<{private_payload:unknown}>('SELECT private_payload FROM round_actions WHERE round_id=$1 ORDER BY sequence',[row.id]);
      const results = await client.query<{private_snapshot:RoundResult}>('SELECT private_snapshot FROM round_results WHERE round_id=$1',[row.id]);
      const members = await client.query<{user_id:string;seat:number;role:string;wager:number|null}>('SELECT user_id,seat,role,wager FROM round_participants WHERE round_id=$1 ORDER BY user_id',[row.id]);
      let restored: RoundState;
      try {
        const saved = row.state_private;
        restored = startRound({id:saved.id,dealerUserId:saved.dealerUserId,now:saved.startedAt,deck:saved.deck,players:saved.players.map(p=>({userId:p.userId,seat:p.seat,wager:p.wager}))});
        for (const entry of saved.log) {
          let action: RoundAction | null = null;
          if (entry.type === 'TIMEOUT') action = {type:'TIMEOUT',roundId:saved.id,turnId:restored.turn!.id};
          else if (entry.source === 'USER' && entry.type === 'INSPECT') action = {type:'INSPECT',roundId:saved.id,expectedVersion:restored.version,actorUserId:entry.actorUserId!,playerUserId:entry.targetUserId!};
          else if (entry.source === 'USER' && (entry.type === 'HIT' || entry.type === 'STAND')) action = {type:entry.type,roundId:saved.id,expectedVersion:restored.version,actorUserId:entry.actorUserId!,turnId:restored.turn!.id};
          if (action) { const next = reduceRound(restored,action,entry.at); ensure(!next.error && next.changed,'RECOVERY_INVALID'); restored=next.state; }
        }
        ensure(saved.id === row.id && canonical(restored) === canonical(saved) && row.version === saved.version && row.phase === saved.phase,'RECOVERY_INVALID');
        const savedMembers=saved.players.map(p=>({user_id:p.userId,seat:p.seat,role:p.role,wager:p.wager})).sort((a,b)=>a.user_id.localeCompare(b.user_id));
        ensure(canonical(savedMembers)===canonical(members.rows),'RECOVERY_INVALID');
        ensure(canonical(recorded.rows.map(r=>r.private_payload)) === canonical(saved.log),'RECOVERY_INVALID');
        const sorted = (list: RoundResult[])=>[...list].sort((a,b)=>a.playerUserId.localeCompare(b.playerUserId));
        ensure(canonical(sorted(results.rows.map(r=>r.private_snapshot))) === canonical(sorted(saved.results)),'RECOVERY_INVALID');
      } catch {
        await this.abortLocked(client,row,'RECOVERY_INVALID');
        return 'ABORTED';
      }
      if (restored.turn && this.clock() >= restored.turn.deadlineAt) {
        const next = reduceRound(restored,{type:'TIMEOUT',roundId:row.id,turnId:restored.turn.id},this.clock());
        ensure(!next.error,'RECOVERY_CLOCK_INVALID');
        await this.persist(client,row.period_id,restored,next.state,null);
        return 'TIMED_OUT';
      }
      await client.query("UPDATE game_table SET state='PLAYING' WHERE id=1");
      return 'RESTORED';
    });
  }
}
