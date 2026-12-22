import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { ensure } from './errors.ts';

export const CONNECTION_LEASE_MS=20_000;
export interface LiveTableRow {
  state:'IDLE'|'PLAYING'|'RECOVERING';version:string;roster_version:string;
  current_period_id:string;active_round_id:string|null;last_round_id:string|null;dealer_user_id:string|null;
}
export async function lockLiveTable(client:PoolClient):Promise<LiveTableRow> {
  const row=(await client.query<LiveTableRow>('SELECT * FROM game_table WHERE id=1 FOR UPDATE')).rows[0];
  ensure(row,'DATABASE_NOT_INITIALIZED',503);
  await client.query('SELECT id FROM periods WHERE id=$1 FOR UPDATE',[row.current_period_id]);
  return row;
}
export async function requireConnection(client:PoolClient,userId:string,sessionId:string,connectionId:string,now:number) {
  const found=await client.query('SELECT 1 FROM live_connections WHERE user_id=$1 AND session_id=$2 AND connection_id=$3 AND lease_until>$4',[userId,sessionId,connectionId,new Date(now)]);
  ensure(found.rowCount===1,'CONTROL_REVOKED',403);
}
export async function cancelTransfers(client:PoolClient) {
  await client.query("UPDATE dealer_transfers SET status='CANCELLED' WHERE status IN ('REQUESTED','APPROVED')");
}
export async function finishSeats(client:PoolClient,now:number) {
  await client.query(`DELETE FROM seats WHERE leave_after_round OR NOT EXISTS (
    SELECT 1 FROM live_connections c JOIN sessions s ON s.id=c.session_id
    WHERE c.user_id=seats.user_id AND c.lease_until>$1 AND s.revoked_at IS NULL AND s.expires_at>$1)`,[new Date(now)]);
  await client.query('UPDATE seats SET ready=false');
  await client.query('UPDATE game_table SET dealer_user_id=NULL WHERE id=1 AND NOT EXISTS(SELECT 1 FROM seats WHERE user_id=game_table.dealer_user_id)');
  await client.query('UPDATE game_table SET roster_version=roster_version+1 WHERE id=1');
  await cancelTransfers(client);
}
export async function tableEvent(client:PoolClient,rosterChanged=false):Promise<string> {
  const table=(await client.query<{version:string}>('UPDATE game_table SET version=version+1,roster_version=roster_version+$1 WHERE id=1 RETURNING version',[rosterChanged?1:0])).rows[0]!;
  if(rosterChanged)await cancelTransfers(client);
  await client.query('INSERT INTO outbox_events(id,aggregate_id,version,type,private_payload) VALUES($1,$2,$3,$4,$5)',[randomUUID(),'table:1',table.version,'TABLE_UPDATED',JSON.stringify({tableVersion:table.version})]);
  return table.version;
}
