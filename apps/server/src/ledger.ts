import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { ensure } from './errors.ts';

export interface Posting { userId: string; delta: bigint }
/** Caller already holds the table/period lock. No mutation of old ledger rows. */
export async function postLedger(client: PoolClient, input: {
  periodId: string; resultId?: string; reversesId?: string; entries: Posting[];
}): Promise<void> {
  ensure(input.entries.length === 2 && input.entries.reduce((sum,e) => sum+e.delta,0n) === 0n,'LEDGER_IMBALANCE');
  ensure(input.entries.every(e => e.delta !== 0n) && new Set(input.entries.map(e => e.userId)).size === 2,'LEDGER_IMBALANCE');
  const entries = [...input.entries].sort((a,b) => a.userId.localeCompare(b.userId));
  await client.query('SELECT user_id FROM accounts WHERE user_id=ANY($1::uuid[]) ORDER BY user_id FOR UPDATE',[entries.map(e => e.userId)]);
  const id = randomUUID();
  await client.query('INSERT INTO ledger_transactions(id,period_id,kind,round_result_id,reverses_transaction_id) VALUES($1,$2,$3,$4,$5)',[id,input.periodId,input.reversesId ? 'ROUND_REVERSAL' : 'ROUND_RESULT',input.resultId ?? null,input.reversesId ?? null]);
  for (const entry of entries) {
    const account = await client.query<{balance: string}>('UPDATE accounts SET balance=balance+$2::bigint,version=version+1 WHERE user_id=$1 RETURNING balance',[entry.userId,entry.delta.toString()]);
    ensure(account.rowCount === 1,'ACCOUNT_NOT_FOUND');
    await client.query('INSERT INTO ledger_entries(id,transaction_id,user_id,delta,balance_after) VALUES($1,$2,$3,$4,$5)',[randomUUID(),id,entry.userId,entry.delta.toString(),account.rows[0]!.balance]);
  }
  await client.query('UPDATE periods SET ledger_version=ledger_version+1 WHERE id=$1',[input.periodId]);
}
