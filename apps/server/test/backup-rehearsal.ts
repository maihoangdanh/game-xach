import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createDeck } from '@xi-dach/game-engine';
import { buildApp } from '../src/app.ts';
import { AuthService } from '../src/auth.ts';
import { createPool, migrate } from '../src/database.ts';
import { GameStore } from '../src/game-store.ts';
import { SettlementService } from '../src/settlement.ts';
import { startTestPostgres } from './postgres.ts';

// Both databases live in a dedicated temporary cluster. Ignore DATABASE_URL.
const cluster = await startTestPostgres();
const source = new URL(cluster.connectionString);
const target = new URL(cluster.connectionString);
target.pathname = '/rehearsal_restore';
const pool = createPool(source.href);
const restored = createPool(target.href);
let archiveDirectory: string | undefined;
let archivePath: string | undefined;
const testPassword = 'backup-fixture-only-password';

function runPg(command: string, database: URL, args: string[]) {
  const binary = process.env.XI_DACH_PG_BIN
    ? join(process.env.XI_DACH_PG_BIN, command + (process.platform === 'win32' ? '.exe' : ''))
    : command;
  execFileSync(binary, [...args, '--dbname', database.pathname.slice(1)], {
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      PGHOST: database.hostname,
      PGPORT: database.port,
      PGUSER: database.username,
      PGPASSWORD: database.password,
    },
    stdio: 'inherit',
    windowsHide: true,
    timeout: 60_000,
  });
}

try {
  await migrate(pool);
  const auth = new AuthService(pool);
  const admin = await auth.bootstrapAdmin({ username: 'backup_admin', displayName: 'Admin', password: testPassword });
  const dealer = await auth.register({ username: 'backup_dealer', displayName: 'An', password: testPassword }, 'fixture-dealer');
  const player = await auth.register({ username: 'backup_player', displayName: 'Bình', password: testPassword }, 'fixture-player');
  const adminSession = await auth.login(admin.username, testPassword, 'fixture-admin');
  const dealerSession = await auth.login(dealer.username, testPassword, 'fixture-dealer');
  const game = new GameStore(pool, {
    deckFactory() {
      const cards = createDeck();
      const firstCards = ['10','A','6','A'].map(rank => cards.splice(cards.findIndex(card => card.rank === rank), 1)[0]!);
      return [...firstCards, ...cards];
    },
  });
  await game.startTrustedRound(dealerSession.token, {
    commandId: 'backup-round', expectedTableVersion: '0',
    players: [{ userId: dealer.id, seat: 0, wager: null }, { userId: player.id, seat: 1, wager: 7 }],
  });
  const settlements = new SettlementService(pool);
  const preview = await settlements.preview(adminSession.token);
  const record = await settlements.close(adminSession.token, { previewId: preview.previewId, commandId: 'backup-close' });
  assert.equal(record.totalPayable, '7');

  archiveDirectory = await mkdtemp(resolve('.test-data/restore-'));
  archivePath = join(archiveDirectory, 'game.dump');
  runPg('pg_dump', source, ['--format=custom', '--file', archivePath]);
  await cluster.admin.query('CREATE DATABASE rehearsal_restore TEMPLATE template0');
  runPg('pg_restore', target, ['--exit-on-error', '--single-transaction', '--no-owner', '--no-privileges', archivePath]);
  runPg('psql', target, ['-X', '--file', resolve('deploy/audit.sql')]);

  await migrate(restored);
  const restoredAuth = new AuthService(restored);
  const restoredAdmin = await restoredAuth.login(admin.username, testPassword, 'fixture-restored-admin');
  const restoredHistory = new SettlementService(restored);
  assert.deepEqual(await restoredHistory.detail(restoredAdmin.token, record.id), record);
  const restoredPlayer = await restoredAuth.login(player.username, testPassword, 'fixture-restored-player');
  assert.equal(restoredPlayer.user.balance, '0');
  assert.equal((await restoredHistory.mine(restoredPlayer.token)).items[0]?.transfers[0]?.amount, '7');
  const app = await buildApp({ pool: restored, origin: 'http://localhost:3000', secureCookies: false });
  try {
    assert.deepEqual((await app.inject('/api/health')).json(), { status: 'ok' });
  } finally {
    await app.close();
  }
  console.log('Restore verified: health OK, 1 completed round, 1 settlement, 0 balance and original 7-xu debt.');
} finally {
  try {
    await pool.end();
    await restored.end();
    await cluster.stop();
  } finally {
    if (archivePath) await rm(archivePath, { force: true });
    if (archiveDirectory) await rmdir(archiveDirectory);
  }
}
