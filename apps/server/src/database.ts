import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { ensure } from './errors.ts';

export function createPool(connectionString: string): Pool {
  return new Pool({ connectionString, max: 10, connectionTimeoutMillis: 5_000, statement_timeout: 15_000, idle_in_transaction_session_timeout: 15_000 });
}
export async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    const value = await work(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
export async function migrate(pool: Pool): Promise<void> {
  await transaction(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock(731401)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT clock_timestamp())');
    const directory = new URL('../migrations/',import.meta.url);
    for (const name of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()) {
      const sql = await readFile(new URL(name,directory),'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const existing = await client.query<{checksum: string}>('SELECT checksum FROM schema_migrations WHERE name=$1',[name]);
      if (existing.rows[0]) { ensure(existing.rows[0].checksum === checksum,'MIGRATION_CHANGED'); continue; }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[name,checksum]);
    }
    const existing = await client.query('SELECT id FROM game_table WHERE id=1');
    if (!existing.rowCount) {
      const periodId = randomUUID();
      await client.query("INSERT INTO periods(id,status) VALUES($1,'OPEN')",[periodId]);
      await client.query("INSERT INTO game_table(id,state,current_period_id) VALUES(1,'IDLE',$1)",[periodId]);
    }
  });
}
