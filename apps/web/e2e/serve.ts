import { createServer } from 'vite';
import { createDeck } from '@xi-dach/game-engine';
import type { Rank } from '@xi-dach/game-engine';
import { startTestPostgres } from '../../server/test/postgres.ts';
import { createPool, migrate } from '../../server/src/database.ts';
import { buildApp } from '../../server/src/app.ts';
import { AuthService } from '../../server/src/auth.ts';
import { unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

// Dedicated temporary database, never DATABASE_URL. Fixed hands make browser tests repeatable.
const postgres = await startTestPostgres();
await unlink('.test-data/web-server-stopped.flag').catch(() => {});
const pool = createPool(postgres.connectionString);
function deck() {
  const cards = createDeck();
  const selected = (['10', '10', '6', '7', '2', '2'] as Rank[]).map(rank => cards.splice(cards.findIndex(card => card.rank === rank), 1)[0]!);
  return [...selected, ...cards];
}
await migrate(pool);
await new AuthService(pool).bootstrapAdmin({
  username: 'browser_admin', displayName: 'Quản trị', password: 'browser-test-password',
});
const app = await buildApp({ pool, origin: 'http://127.0.0.1:5173', secureCookies: false, realtime: { deckFactory: deck } });
app.post('/api/__test/shutdown', async (_request, reply) => { reply.send({ ok: true }); setTimeout(() => { void close(); }, 100); });
await app.listen({ host: '127.0.0.1', port: 0 });
const address = app.server.address();
if (!address || typeof address === 'string') throw new Error('Missing backend port');
const target = `http://127.0.0.1:${address.port}`;
const web = await createServer({
  configFile: 'apps/web/vite.config.ts',
  cacheDir: resolve('.test-data', `vite-browser-${randomUUID()}`),
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true,
    proxy: { '/api': { target }, '/socket.io': { target, ws: true } },
  },
}).catch(async error => {
  await app.close(); await pool.end(); await postgres.stop();
  throw error;
});
await web.listen().catch(async error => { await close(); throw error; });
console.log('Browser test app ready at http://127.0.0.1:5173 (temporary PostgreSQL).');
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await web.close(); await app.close(); await pool.end(); await postgres.stop();
  await writeFile('.test-data/web-server-stopped.flag', 'stopped');
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void close().finally(() => process.exit()); });
// Playwright may force-kill process trees on Windows. Tests call this endpoint first
// so the private cluster is stopped normally before the webServer process exits.
