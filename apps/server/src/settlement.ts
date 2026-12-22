import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { authenticate } from './auth.ts';
import { transaction } from './database.ts';
import { ensure } from './errors.ts';
import { cancelTransfers, lockLiveTable } from './table-state.ts';
import type { LiveTableRow } from './table-state.ts';

export interface SettlementLine {
  userId: string;
  username: string;
  displayName: string;
  net: string;
  grossWins: string;
  grossLosses: string;
  completedRoundCount: number;
}
export interface SettlementTransfer {
  payerUserId: string;
  receiverUserId: string;
  amount: string;
}
interface Summary {
  periodId: string;
  openedAt: string;
  completedRoundCount: number;
  abortedRoundCount: number;
  rounds: { id: string; phase: string; ruleVersion: string }[];
  lines: SettlementLine[];
  transfers: SettlementTransfer[];
  totalReceivable: string;
  totalPayable: string;
}
export interface SettlementPreview extends Summary {
  previewId: string;
  previewedAt: string;
  ledgerVersion: string;
  tableVersion: string;
}
export interface Settlement extends Summary {
  id: string;
  adminUserId: string;
  closedAt: string;
  localDate: string;
  dailySequence: number;
}
export type SettlementHeader = Pick<Settlement, 'id' | 'periodId' | 'openedAt' | 'closedAt' | 'localDate' |
  'dailySequence' | 'completedRoundCount' | 'abortedRoundCount' | 'totalReceivable' | 'totalPayable'>;
export interface PersonalSettlement {
  period: Omit<SettlementHeader, 'totalReceivable' | 'totalPayable'>;
  line: SettlementLine;
  transfers: (SettlementTransfer & { counterpartyName: string })[];
}

export function allocateTransfers(lines: Pick<SettlementLine, 'userId' | 'net'>[]): SettlementTransfer[] {
  const byAmount = (a: { id: string; left: bigint }, b: { id: string; left: bigint }) =>
    a.left === b.left ? (a.id < b.id ? -1 : Number(a.id > b.id)) : a.left > b.left ? -1 : 1;
  const payers = lines.filter(line => BigInt(line.net) < 0n)
    .map(line => ({ id: line.userId, left: -BigInt(line.net) })).sort(byAmount);
  const receivers = lines.filter(line => BigInt(line.net) > 0n)
    .map(line => ({ id: line.userId, left: BigInt(line.net) })).sort(byAmount);
  const transfers: SettlementTransfer[] = [];
  let i = 0, j = 0;
  while (i < payers.length && j < receivers.length) {
    const payer = payers[i]!, receiver = receivers[j]!;
    const amount = payer.left < receiver.left ? payer.left : receiver.left;
    transfers.push({ payerUserId: payer.id, receiverUserId: receiver.id, amount: amount.toString() });
    payer.left -= amount;
    receiver.left -= amount;
    if (payer.left === 0n) i++;
    if (receiver.left === 0n) j++;
  }
  ensure(i === payers.length && j === receivers.length, 'LEDGER_IMBALANCE');
  return transfers;
}

function header(record: Settlement): SettlementHeader {
  const { id, periodId, openedAt, closedAt, localDate, dailySequence,
    completedRoundCount, abortedRoundCount, totalReceivable, totalPayable } = record;
  return { id, periodId, openedAt, closedAt, localDate, dailySequence,
    completedRoundCount, abortedRoundCount, totalReceivable, totalPayable };
}

export class SettlementService {
  private readonly pool: Pool;
  private readonly clock: () => number;

  constructor(pool: Pool, clock: () => number = Date.now) {
    this.pool = pool;
    this.clock = clock;
  }

  private async admin(client: Pool | PoolClient, token: string, lock = false) {
    const actor = await authenticate(client, token, this.clock(), lock);
    ensure(actor.role === 'ADMIN', 'FORBIDDEN', 403);
    return actor;
  }

  private async openPeriod(client: PoolClient, table: LiveTableRow) {
    ensure(table.state === 'IDLE' && table.active_round_id === null, 'ROUND_IN_PROGRESS');
    const period = (await client.query<{ opened_at: Date; ledger_version: string }>(
      "SELECT opened_at,ledger_version FROM periods WHERE id=$1 AND status='OPEN'", [table.current_period_id])).rows[0];
    ensure(period, 'PREVIEW_STALE');
    return period;
  }

  private async summarize(client: PoolClient, periodId: string, openedAt: Date): Promise<Summary> {
    const { rows: rounds } = await client.query<Summary['rounds'][number]>(
      'SELECT id, phase, rule_version AS "ruleVersion" FROM rounds WHERE period_id=$1 ORDER BY started_at,id', [periodId]);
    const completedRoundCount = rounds.filter(round => round.phase === 'COMPLETED').length;
    const abortedRoundCount = rounds.filter(round => round.phase === 'ABORTED').length;
    ensure(completedRoundCount + abortedRoundCount === rounds.length, 'ROUND_IN_PROGRESS');
    ensure(completedRoundCount > 0, 'EMPTY_PERIOD');
    const { rows } = await client.query<SettlementLine & { liveBalance: string; postings: string; participated: boolean }>(`
      WITH members AS (
        SELECT p.user_id,count(*) FILTER (WHERE r.phase='COMPLETED')::int AS completed
        FROM round_participants p JOIN rounds r ON r.id=p.round_id
        WHERE r.period_id=$1 GROUP BY p.user_id
      ), totals AS (
        SELECT e.user_id,sum(e.delta) AS net,
          sum(e.delta) FILTER (WHERE r.phase='COMPLETED' AND e.delta>0) AS wins,
          sum(-e.delta::numeric) FILTER (WHERE r.phase='COMPLETED' AND e.delta<0) AS losses
        FROM ledger_transactions t JOIN ledger_entries e ON e.transaction_id=t.id
        LEFT JOIN round_results rr ON rr.id=t.round_result_id LEFT JOIN rounds r ON r.id=rr.round_id
        WHERE t.period_id=$1 AND t.kind IN ('ROUND_RESULT','ROUND_REVERSAL')
        GROUP BY e.user_id
      )
      SELECT a.user_id AS "userId", u.username, u.display_name AS "displayName",
        a.balance AS "liveBalance", coalesce(t.net,0)::text AS postings,
        (coalesce(t.wins,0)-coalesce(t.losses,0))::text AS net,
        coalesce(t.wins,0)::text AS "grossWins", coalesce(t.losses,0)::text AS "grossLosses",
        coalesce(m.completed,0) AS "completedRoundCount", m.user_id IS NOT NULL AS participated
      FROM accounts a JOIN users u ON u.id=a.user_id
      LEFT JOIN members m ON m.user_id=a.user_id LEFT JOIN totals t ON t.user_id=a.user_id
      ORDER BY a.user_id`, [periodId]);
    ensure(rows.reduce((total, row) => total + BigInt(row.liveBalance), 0n) === 0n, 'LEDGER_IMBALANCE');
    const lines: SettlementLine[] = [];
    let receivable = 0n, payable = 0n;
    for (const { liveBalance, postings, participated, ...line } of rows) {
      ensure(liveBalance === postings && postings === line.net, 'BALANCE_MISMATCH');
      const net = BigInt(line.net);
      if (net > 0n) receivable += net;
      else payable -= net;
      if (participated || net !== 0n) lines.push(line);
    }
    ensure(receivable === payable, 'LEDGER_IMBALANCE');
    return { periodId, openedAt: openedAt.toISOString(), completedRoundCount, abortedRoundCount, rounds,
      lines, transfers: allocateTransfers(lines), totalReceivable: receivable.toString(), totalPayable: payable.toString() };
  }

  async preview(token: string): Promise<SettlementPreview> {
    return transaction(this.pool, async client => {
      const table = await lockLiveTable(client);
      const actor = await this.admin(client, token, true);
      const period = await this.openPeriod(client, table);
      const summary = await this.summarize(client, table.current_period_id, period.opened_at);
      const previewId = randomUUID(), previewedAt = new Date(this.clock()).toISOString();
      await client.query(`INSERT INTO settlement_previews
        (id,admin_user_id,period_id,ledger_version,table_version,snapshot,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7)`, [previewId, actor.id, summary.periodId, period.ledger_version,
        table.version, JSON.stringify(summary), previewedAt]);
      return { ...summary, previewId, previewedAt, ledgerVersion: period.ledger_version, tableVersion: table.version };
    });
  }

  async close(token: string, { previewId, commandId }: { previewId: string; commandId: string }): Promise<Settlement> {
    return transaction(this.pool, async client => {
      const table = await lockLiveTable(client);
      const actor = await this.admin(client, token, true);
      const hash = createHash('sha256').update(`PERIOD_CLOSE:${previewId}`).digest('hex');
      const receipt = (await client.query<{ payload_hash: string; response: Settlement }>(
        'SELECT payload_hash,response FROM command_receipts WHERE actor_key=$1 AND command_id=$2', [actor.id, commandId])).rows[0];
      if (receipt) {
        ensure(receipt.payload_hash === hash, 'IDEMPOTENCY_CONFLICT');
        return receipt.response;
      }
      const period = await this.openPeriod(client, table);
      const preview = (await client.query<{ period_id: string; ledger_version: string; table_version: string; snapshot: Summary }>(
        'SELECT period_id,ledger_version,table_version,snapshot FROM settlement_previews WHERE id=$1 AND admin_user_id=$2',
        [previewId, actor.id])).rows[0];
      ensure(preview && preview.period_id === table.current_period_id && preview.table_version === table.version
        && preview.ledger_version === period.ledger_version, 'PREVIEW_STALE');
      await client.query('SELECT user_id FROM accounts ORDER BY user_id FOR UPDATE');
      const summary = await this.summarize(client, table.current_period_id, period.opened_at);
      // JSONB normalizes object key order, so compare as JSONB rather than text.
      const same = await client.query<{ same: boolean }>(
        'SELECT snapshot=$2::jsonb AS same FROM settlement_previews WHERE id=$1', [previewId, JSON.stringify(summary)]);
      ensure(same.rows[0]?.same, 'PREVIEW_STALE');
      const id = randomUUID(), nextPeriodId = randomUUID(), closedAt = new Date(this.clock()).toISOString();
      const { localDate, dailySequence } = (await client.query<{ localDate: string; dailySequence: number }>(`
        WITH day AS (SELECT ($1::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS value)
        SELECT to_char(day.value,'YYYY-MM-DD') AS "localDate",
          (SELECT coalesce(max(daily_sequence),0)+1 FROM settlements WHERE local_date=day.value) AS "dailySequence"
        FROM day`, [closedAt])).rows[0]!;
      const record = { ...summary, id, adminUserId: actor.id, closedAt, localDate, dailySequence };
      const serialized = JSON.stringify(record);
      await client.query(`INSERT INTO settlements(id,period_id,admin_user_id,command_id,closed_at,local_date,daily_sequence,snapshot)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [id, summary.periodId, actor.id, commandId, closedAt, localDate, dailySequence, serialized]);
      await client.query(`INSERT INTO settlement_lines
        SELECT $1,x."userId",x.username,x."displayName",x.net,x."grossWins",x."grossLosses",x."completedRoundCount"
        FROM jsonb_to_recordset($2::jsonb) AS x("userId" uuid, username text, "displayName" text, net bigint,
          "grossWins" numeric, "grossLosses" numeric, "completedRoundCount" integer)`, [id, JSON.stringify(summary.lines)]);
      await client.query(`INSERT INTO settlement_transfers
        SELECT $1,ordinality,(item->>'payerUserId')::uuid,(item->>'receiverUserId')::uuid,(item->>'amount')::numeric
        FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS items(item,ordinality)`, [id, JSON.stringify(summary.transfers)]);
      const tx = randomUUID();
      await client.query("INSERT INTO ledger_transactions(id,period_id,kind,settlement_id) VALUES($1,$2,'PERIOD_CLOSE',$3)",
        [tx, summary.periodId, id]);
      await client.query('UPDATE accounts SET balance=0,version=version+1 WHERE balance<>0');
      await client.query(`INSERT INTO ledger_entries(id,transaction_id,user_id,delta,balance_after)
        SELECT gen_random_uuid(),$1,user_id,-net_before_reset::numeric,0 FROM settlement_lines
        WHERE settlement_id=$2 AND net_before_reset<>0`, [tx, id]);
      await client.query("UPDATE periods SET status='CLOSED',closed_at=$2,ledger_version=ledger_version+1 WHERE id=$1", [summary.periodId, closedAt]);
      await client.query("INSERT INTO periods(id,status,opened_at) VALUES($1,'OPEN',$2)", [nextPeriodId, closedAt]);
      await client.query('UPDATE seats SET ready=false WHERE ready');
      await cancelTransfers(client);
      const version = (await client.query<{ version: string }>(
        'UPDATE game_table SET current_period_id=$1,version=version+1 WHERE id=1 RETURNING version', [nextPeriodId])).rows[0]!.version;
      await client.query(`INSERT INTO outbox_events(id,aggregate_id,version,type,private_payload)
        VALUES($1,'table:1',$2,'PERIOD_CLOSED',$3)`, [randomUUID(), version, JSON.stringify({
        settlementId: id, periodId: summary.periodId, nextPeriodId,
      })]);
      await client.query('INSERT INTO command_receipts(actor_key,command_id,payload_hash,response) VALUES($1,$2,$3,$4)',
        [actor.id, commandId, hash, serialized]);
      return record;
    });
  }

  async detail(token: string, id: string): Promise<Settlement> {
    await this.admin(this.pool, token);
    const row = (await this.pool.query<{ snapshot: Settlement }>('SELECT snapshot FROM settlements WHERE id=$1', [id])).rows[0];
    ensure(row, 'SETTLEMENT_NOT_FOUND', 404);
    return row.snapshot;
  }

  private async page(cursor: string | undefined, userId: string | null) {
    const { rows } = await this.pool.query<{ snapshot: Settlement }>(`
      SELECT s.snapshot FROM settlements s
      WHERE ($1::uuid IS NULL OR (s.closed_at,s.daily_sequence,s.id)<
        (SELECT closed_at,daily_sequence,id FROM settlements WHERE id=$1))
      AND ($2::uuid IS NULL OR EXISTS (
        SELECT 1 FROM settlement_lines l WHERE l.settlement_id=s.id AND l.user_id=$2
      ))
      ORDER BY s.closed_at DESC,s.daily_sequence DESC,s.id DESC LIMIT 26`, [cursor ?? null, userId]);
    const records = rows.slice(0, 25).map(row => row.snapshot);
    return { records, nextCursor: rows.length > 25 ? records.at(-1)!.id : null };
  }

  async list(token: string, cursor?: string) {
    await this.admin(this.pool, token);
    const { records, nextCursor } = await this.page(cursor, null);
    return { items: records.map(header), nextCursor };
  }

  async mine(token: string, cursor?: string): Promise<{ items: PersonalSettlement[]; nextCursor: string | null }> {
    const user = await authenticate(this.pool, token, this.clock());
    const { records, nextCursor } = await this.page(cursor, user.id);
    return { items: records.map(record => {
      const { totalReceivable: _receivable, totalPayable: _payable, ...period } = header(record);
      return {
        period,
        line: record.lines.find(line => line.userId === user.id)!,
        transfers: record.transfers.filter(t => t.payerUserId === user.id || t.receiverUserId === user.id).map(t => ({
          ...t,
          counterpartyName: record.lines.find(line => line.userId ===
            (t.payerUserId === user.id ? t.receiverUserId : t.payerUserId))!.displayName,
        })),
      };
    }), nextCursor };
  }
}
