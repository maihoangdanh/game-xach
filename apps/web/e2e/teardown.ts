import { access } from 'node:fs/promises';
export default async function teardown() {
  await fetch('http://127.0.0.1:5173/api/__test/shutdown', { method: 'POST', headers: { origin: 'http://127.0.0.1:5173' } });
  for (let attempt = 0; attempt < 150; attempt++) {
    try { await access('.test-data/web-server-stopped.flag'); return; } catch { await new Promise(resolve => setTimeout(resolve, 200)); }
  }
  throw new Error('Temporary PostgreSQL cleanup did not finish');
}
