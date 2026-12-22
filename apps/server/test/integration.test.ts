import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import type { FastifyInstance } from 'fastify';
import { createDeck } from '@xi-dach/game-engine';
import type { Rank, RoundState } from '@xi-dach/game-engine';
import { startTestPostgres } from './postgres.ts';
import { migrate, transaction } from '../src/database.ts';
import { AuthService, tokenHash } from '../src/auth.ts';
import { GameStore } from '../src/game-store.ts';
import { buildApp } from '../src/app.ts';
import { SettlementService, allocateTransfers } from '../src/settlement.ts';

let pg:Awaited<ReturnType<typeof startTestPostgres>>;
let pool:Pool;
let schema:string;
let clock:number;
let auth:AuthService;
let app:FastifyInstance|undefined;
const password='integration-password-123';
beforeAll(async()=>{pg=await startTestPostgres();},120_000);
afterAll(async()=>{if(pg) await pg.stop();},60_000);
beforeEach(async()=>{
  schema=`test_${randomUUID().replaceAll('-','')}`;
  await pg.admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString:pg.connectionString,options:`-c search_path=${schema}`,max:10});
  await migrate(pool);
  clock=1_800_000_000_000;
  auth=new AuthService(pool,()=>clock);
},30_000);
afterEach(async()=>{
  if(app){await app.close();app=undefined;}
  if(pool)await pool.end();
  if(schema){if(!/^test_[a-f0-9]{32}$/.test(schema))throw new Error('Unsafe test schema');await pg.admin.query(`DROP SCHEMA ${schema} CASCADE`);}
},30_000);

async function users(count=2) {
  const result=[];
  for(let i=0;i<count;i++) {
    const user=await auth.register({username:`user_${i}`,displayName:`Người ${i}`,password},`ip-${i}`);
    const login=await auth.login(user.username,password,`ip-${i}`);
    result.push({...user,token:login.token});
  }
  return result;
}
function deckFor(dealer:Rank[],players:Rank[][],draws:Rank[]=[]) {
  const pool=createDeck(),ranks:Rank[]=[];
  for(let pass=0;pass<2;pass++){for(const p of players)ranks.push(p[pass]!);ranks.push(dealer[pass]!);}
  ranks.push(...draws);
  const cards=ranks.map(rank=>{const index=pool.findIndex(c=>c.rank===rank);if(index<0)throw new Error('Invalid fixture');return pool.splice(index,1)[0]!;});
  return [...cards,...pool];
}
async function setup(dealer:Rank[]=['10','7'],players:Rank[][]=[['10','6']],draws:Rank[]=[]) {
  const accounts=await users(players.length+1);
  const store=new GameStore(pool,{clock:()=>clock,deckFactory:()=>deckFor(dealer,players,draws)});
  const reply=await store.startTrustedRound(accounts[0]!.token,{commandId:'start',expectedTableVersion:'0',players:accounts.map((u,i)=>({userId:u.id,seat:i,wager:i===0?null:7}))});
  return {accounts,store,id:reply.roundId,reply};
}
async function state(id:string):Promise<RoundState>{return (await pool.query('SELECT state_private FROM rounds WHERE id=$1',[id])).rows[0].state_private;}
async function balances(){return (await pool.query<{user_id:string;balance:string}>('SELECT user_id,balance FROM accounts ORDER BY user_id')).rows;}
async function counts(){
  const result:Record<string,number>={};
  for(const table of ['rounds','round_results','ledger_entries','ledger_transactions','round_actions','command_receipts','outbox_events'])result[table]=Number((await pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
  return result;
}
async function inspect(store:GameStore,token:string,id:string,target:string,commandId='inspect') {
  const s=await state(id);
  return store.apply(token,{type:'INSPECT',roundId:id,expectedVersion:s.version,playerUserId:target,commandId});
}

describe('Admin period close', () => {
  const service = () => new SettlementService(pool, () => clock);
  async function administrator(username = 'settlement_admin') {
    const admin = await auth.bootstrapAdmin({ username, displayName: 'Quản trị', password });
    return { ...admin, ...(await auth.login(username, password, 'admin-ip')) };
  }
  async function play(dealer: Awaited<ReturnType<typeof users>>[number], player: typeof dealer,
    wager: number, dealerHand: Rank[] = ['A', 'A'], playerHand: Rank[] = ['10', '6']) {
    const store = new GameStore(pool, { clock: () => clock, deckFactory: () => deckFor(dealerHand, [playerHand]) });
    const version = (await pool.query('SELECT version FROM game_table')).rows[0].version;
    return store.startTrustedRound(dealer.token, { commandId: randomUUID(), expectedTableVersion: version,
      players: [{ userId: dealer.id, seat: 0, wager: null }, { userId: player.id, seat: 1, wager }] });
  }
  it('S03–S08/S16/S21/S24 stores exact debts, resets offline balances and returns only personal rows', async () => {
    const admin = await administrator();
    const [an, binh, cuong, dung, newcomer, tied] = await users(6);
    await play(an!, cuong!, 10);
    await play(an!, dung!, 8);
    await play(binh!, cuong!, 5);
    await play(binh!, dung!, 2);
    await play(an!, tied!, 1, ['A', 'A'], ['A', 'A']);
    const preview = await service().preview(admin.token);
    expect([preview.totalPayable, preview.totalReceivable]).toEqual(['25', '25']);
    expect(preview.transfers).toEqual([
      { payerUserId: cuong!.id, receiverUserId: an!.id, amount: '15' },
      { payerUserId: dung!.id, receiverUserId: an!.id, amount: '3' },
      { payerUserId: dung!.id, receiverUserId: binh!.id, amount: '7' },
    ]);
    expect(preview.lines.find(line => line.userId === tied!.id)?.net).toBe('0');
    expect(preview.lines.some(line => line.userId === newcomer!.id)).toBe(false);
    const command = { previewId: preview.previewId, commandId: 'close-period' };
    const [record, retry] = await Promise.all([service().close(admin.token, command), service().close(admin.token, command)]);
    expect(retry).toEqual(record);
    await expect(service().close(admin.token, { ...command, previewId: randomUUID() }))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect((await balances()).every(row => row.balance === '0')).toBe(true);
    expect((await pool.query('SELECT count(*) n FROM periods')).rows[0].n).toBe('2');
    expect((await pool.query("SELECT count(*) n FROM ledger_transactions WHERE kind='PERIOD_CLOSE'")).rows[0].n).toBe('1');
    await pool.query("UPDATE users SET display_name='Tên mới' WHERE id=$1", [an!.id]);
    const personal = (await service().mine(cuong!.token)).items[0]!;
    expect(personal.line.net).toBe('-15');
    expect(personal.transfers).toEqual([{ ...preview.transfers[0], counterpartyName: an!.displayName }]);
    expect(JSON.stringify(personal)).not.toContain(binh!.id);
    expect((await service().detail(admin.token, record.id)).lines).toEqual(preview.lines);
    expect((await service().mine(newcomer!.token)).items).toEqual([]);
  }, 30_000);

  it('S01/S02/S12/S19 validates permission, empty period, active round and stale preview', async () => {
    const admin = await administrator();
    const [dealer, player] = await users();
    await expect(service().preview(player!.token)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service().list(player!.token)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service().preview(admin.token)).rejects.toMatchObject({ code: 'EMPTY_PERIOD' });
    await play(dealer!, player!, 5);
    const preview = await service().preview(admin.token);
    const active = await play(dealer!, player!, 2, ['10', '7']);
    const command = { commandId: 'stale', previewId: preview.previewId };
    await expect(service().close(player!.token, command)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service().close(admin.token, command)).rejects.toMatchObject({ code: 'ROUND_IN_PROGRESS' });
    await new GameStore(pool, { clock: () => clock }).abort(active.roundId, 'Test recovery');
    await expect(service().close(admin.token, command)).rejects.toMatchObject({ code: 'PREVIEW_STALE' });
    expect(await service().preview(admin.token)).toMatchObject({ abortedRoundCount: 1, totalPayable: '5' });
  });

  it('S09/S15/S17/S20 rolls back failures and closes at most once per period, including all-push rounds', async () => {
    const admin = await administrator();
    const [dealer, player, second] = await users(3);
    await pool.query("UPDATE users SET role='ADMIN' WHERE id=$1", [second!.id]);
    const round = () => play(dealer!, player!, 5, ['A', 'A'], ['A', 'A']);
    await round();
    const preview = await service().preview(admin.token);
    const competing = await service().preview(second!.token);
    await pool.query(`CREATE FUNCTION fail_period_close() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'test rollback'; END $$;
      CREATE TRIGGER fail_period_close BEFORE INSERT ON outbox_events FOR EACH ROW
      WHEN (NEW.type='PERIOD_CLOSED') EXECUTE FUNCTION fail_period_close()`);
    const first = { commandId: 'first', previewId: preview.previewId };
    await expect(service().close(admin.token, first)).rejects.toThrow('test rollback');
    expect((await service().list(admin.token)).items).toEqual([]);
    expect((await pool.query('SELECT count(*) n FROM periods')).rows[0].n).toBe('1');
    await pool.query('DROP TRIGGER fail_period_close ON outbox_events');
    const attempts = await Promise.allSettled([
      service().close(admin.token, first),
      service().close(second!.token, { ...first, previewId: competing.previewId }),
    ]);
    expect(attempts.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    await round();
    const next = await service().preview(admin.token);
    expect(await service().close(admin.token, { commandId: 'second', previewId: next.previewId }))
      .toMatchObject({ dailySequence: 2, totalReceivable: '0', transfers: [] });
  });

  it('orders equal balances by account ID and preserves exact values beyond JS safe integers', () => {
    const value = '9007199254740993';
    expect(allocateTransfers([{ userId: 'b', net: value }, { userId: 'a', net: value },
      { userId: 'c', net: '-18014398509481986' }])).toEqual([
      { payerUserId: 'c', receiverUserId: 'a', amount: value },
      { payerUserId: 'c', receiverUserId: 'b', amount: value },
    ]);
  });

  it('S10/S11/S22 serializes START against close and preserves live seats on success', async () => {
    const admin = await administrator();
    const [dealer, player] = await users();
    await play(dealer!, player!, 5);
    await pool.query('INSERT INTO seats(user_id,seat_index,wager,ready) VALUES($1,0,NULL,false),($2,1,5,true)',
      [dealer!.id, player!.id]);
    await pool.query('UPDATE game_table SET dealer_user_id=$1', [dealer!.id]);
    const preview = await service().preview(admin.token);
    const game = new GameStore(pool, { clock: () => clock, deckFactory: () => deckFor(['10', '7'], [['10', '6']]) });
    const command = { commandId: 'racing-start', expectedTableVersion: preview.tableVersion,
      players: [{ userId: dealer!.id, seat: 0, wager: null }, { userId: player!.id, seat: 1, wager: 5 }] };
    const [close, start] = await Promise.allSettled([
      service().close(admin.token, { commandId: 'racing-close', previewId: preview.previewId }),
      game.startTrustedRound(dealer!.token, command),
    ]);
    if (close.status === 'fulfilled') {
      expect(start).toMatchObject({ status: 'rejected', reason: { code: 'STALE_STATE' } });
      expect((await pool.query('SELECT dealer_user_id,state FROM game_table')).rows[0])
        .toEqual({ dealer_user_id: dealer!.id, state: 'IDLE' });
      expect((await pool.query('SELECT ready FROM seats ORDER BY seat_index')).rows)
        .toEqual([{ ready: false }, { ready: false }]);
    } else {
      expect(close.reason).toMatchObject({ code: 'ROUND_IN_PROGRESS' });
      expect(start.status).toBe('fulfilled');
      expect((await service().list(admin.token)).items).toEqual([]);
      expect((await balances()).map(row => row.balance).sort()).toEqual(['-5', '0', '5']);
    }
  });

  it('S13/S14 refuses both an unbalanced total and offsets that hide per-account corruption', async () => {
    const admin = await administrator();
    const [dealer, player] = await users();
    await play(dealer!, player!, 5);
    const preview = await service().preview(admin.token);
    const command = { commandId: 'corrupt-balance', previewId: preview.previewId };
    // This isolated schema intentionally simulates bad data predating the integrity guard.
    await pool.query('ALTER TABLE accounts DISABLE TRIGGER check_account_sum');
    await pool.query('UPDATE accounts SET balance=6 WHERE user_id=$1', [dealer!.id]);
    await expect(service().close(admin.token, command)).rejects.toMatchObject({ code: 'LEDGER_IMBALANCE' });
    await pool.query('UPDATE accounts SET balance=-6 WHERE user_id=$1', [player!.id]);
    await expect(service().close(admin.token, command)).rejects.toMatchObject({ code: 'BALANCE_MISMATCH' });
    expect((await service().list(admin.token)).items).toEqual([]);
  });
});

describe('PostgreSQL accounts and sessions',()=>{
  it('migrates on a real PostgreSQL server and is repeatable',async()=>{
    await migrate(pool);
    expect((await pool.query('SELECT state FROM game_table')).rows).toEqual([{state:'IDLE'}]);
    expect((await pool.query('SELECT version()')).rows[0].version).toContain('PostgreSQL');
  });
  it('A01 creates USER and zero account atomically, stores only Argon2id hash',async()=>{
    const user=await auth.register({username:'Alice',displayName:'Alice',password},'ip');
    expect(user).toMatchObject({role:'USER',balance:'0'});
    const row=(await pool.query('SELECT password_hash FROM users WHERE id=$1',[user.id])).rows[0];
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
    expect(row.password_hash).not.toContain(password);
  });
  it('A02 normalization and concurrent duplicate registrations allow one account',async()=>{
    const results=await Promise.allSettled([' Alice ','alice'].map(username=>auth.register({username,displayName:'A',password},username)));
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect((await pool.query('SELECT count(*) n FROM accounts')).rows[0].n).toBe('1');
    expect(results.find(r=>r.status==='rejected')).toMatchObject({reason:{code:'USERNAME_TAKEN'}});
  });
  it('wrong credentials do not create sessions; unknown user returns same error',async()=>{
    await auth.register({username:'alice',displayName:'A',password},'ip');
    for(const username of ['alice','unknown'])await expect(auth.login(username,'wrong-password','ip')).rejects.toMatchObject({code:'INVALID_CREDENTIALS'});
    expect((await pool.query('SELECT count(*) n FROM sessions')).rows[0].n).toBe('0');
  });
  it('A07 login replaces prior session, stores hashed token and logout revokes',async()=>{
    const [user]=await users(1);
    const second=await auth.login(user!.username,password,'ip2');
    await expect(auth.me(user!.token)).rejects.toMatchObject({code:'AUTH_REQUIRED'});
    expect(await auth.me(second.token)).toMatchObject({id:user!.id,balance:'0'});
    const tokens=(await pool.query('SELECT token_hash FROM sessions')).rows.map(r=>r.token_hash);
    expect(tokens).toContain(tokenHash(second.token));expect(tokens).not.toContain(second.token);
    await auth.logout(second.token);await expect(auth.me(second.token)).rejects.toMatchObject({code:'AUTH_REQUIRED'});
  });
  it('concurrent logins leave exactly one active session',async()=>{
    await auth.register({username:'alice',displayName:'A',password},'ip');
    const sessions=await Promise.all([auth.login('alice',password,'a'),auth.login('alice',password,'b')]);
    const outcomes=await Promise.allSettled(sessions.map(s=>auth.me(s.token)));
    expect(outcomes.filter(o=>o.status==='fulfilled')).toHaveLength(1);
  });
  it('expired sessions cannot authenticate',async()=>{
    const [user]=await users(1);clock+=7*24*60*60*1000;
    await expect(auth.me(user!.token)).rejects.toMatchObject({code:'AUTH_REQUIRED'});
  });
  it('rate limits persist across service instances',async()=>{
    for(let i=0;i<10;i++)await expect(auth.login('missing','wrong-password','ip')).rejects.toMatchObject({code:'INVALID_CREDENTIALS'});
    await expect(new AuthService(pool,()=>clock).login('missing','wrong-password','ip')).rejects.toMatchObject({code:'RATE_LIMITED'});
    clock+=15*60*1000;
    await expect(auth.login('missing','wrong-password','ip')).rejects.toMatchObject({code:'INVALID_CREDENTIALS'});
  },15_000);
  it('bootstrap creates only one Admin without default credentials',async()=>{
    const admin=await auth.bootstrapAdmin({username:'owner',displayName:'Chủ bàn',password});
    expect(admin.role).toBe('ADMIN');
    await expect(auth.bootstrapAdmin({username:'owner2',displayName:'A',password})).rejects.toMatchObject({code:'ADMIN_ALREADY_EXISTS'});
  });
});

describe('HTTP auth and safe history',()=>{
  const origin='https://game.example';
  async function http(){app=await buildApp({pool,origin,secureCookies:true,clock:()=>clock});return app;}
  it('register/login/me/logout use secure cookie and never return hashes or tokens',async()=>{
    const api=await http();
    const register=await api.inject({method:'POST',url:'/api/auth/register',headers:{origin},payload:{username:'alice',displayName:'Alice',password}});
    expect(register.statusCode).toBe(201);expect(register.json().balance).toBe('0');
    const login=await api.inject({method:'POST',url:'/api/auth/login',headers:{origin},payload:{username:'Alice',password}});
    expect(login.statusCode).toBe(200);
    const header=String(login.headers['set-cookie']);
    expect(header).toContain('HttpOnly');expect(header).toContain('Secure');expect(header).toContain('SameSite=Strict');
    expect(header).toContain('__Host-xi_dach_session=');
    expect(login.body).not.toContain('password');expect(login.body).not.toContain('token');
    const cookie=header.split(';')[0]!;
    expect((await api.inject({url:'/api/me',headers:{cookie}})).statusCode).toBe(200);
    expect((await api.inject({method:'POST',url:'/api/auth/logout',headers:{origin,cookie}})).statusCode).toBe(204);
    expect((await api.inject({url:'/api/me',headers:{cookie}})).statusCode).toBe(401);
  });
  it('A03 rejects unauthenticated me, cross-origin writes and role/balance injection',async()=>{
    const api=await http();
    expect((await api.inject({url:'/api/me'})).statusCode).toBe(401);
    for(const headers of [{},{origin:'https://evil.example'}])expect((await api.inject({method:'POST',url:'/api/auth/register',headers,payload:{username:'alice',displayName:'A',password}})).statusCode).toBe(403);
    expect((await api.inject({method:'POST',url:'/api/auth/register',headers:{origin},payload:{username:'alice',displayName:'A',password,role:'ADMIN',balance:100}})).statusCode).toBe(400);
    expect((await pool.query('SELECT count(*) n FROM users')).rows[0].n).toBe('0');
  });
  it('malformed JSON stays a client error and oversized bodies are rejected',async()=>{
    const api=await http();
    expect((await api.inject({method:'POST',url:'/api/auth/login',headers:{origin,'content-type':'application/json'},payload:'{bad'})).statusCode).toBe(400);
    expect((await api.inject({method:'POST',url:'/api/auth/login',headers:{origin},payload:{username:'alice',password:'x'.repeat(9_000)}})).statusCode).toBe(413);
  });
  it('P01/P03/P04/P05 history hides dealer cards and serves only own frozen snapshot',async()=>{
    const {accounts,store,id}=await setup(['10','7'],[['10','6'],['9','9']],['8']);
    await inspect(store,accounts[0]!.token,id,accounts[1]!.id);
    const api=await http(),cookie=`__Host-xi_dach_session=${accounts[1]!.token}`;
    const detail=(await api.inject({url:`/api/rounds/${id}`,headers:{cookie}})).json();
    expect(detail.players.find((p:{role:string})=>p.role==='DEALER').cards).toBeNull();
    expect(JSON.stringify(detail)).not.toMatch(/state_private|dealerCards|deckCursor|password_hash|reason/);
    const resultId=detail.results[0].id;
    const snapshot=await api.inject({url:`/api/results/${resultId}/dealer-snapshot`,headers:{cookie}});
    expect(snapshot.json().hand.score).toBe(17);
    expect((await api.inject({url:`/api/results/${resultId}/dealer-snapshot`,headers:{cookie:`__Host-xi_dach_session=${accounts[2]!.token}`}})).statusCode).toBe(403);
    let s=await state(id);
    await store.apply(accounts[2]!.token,{commandId:'stand',type:'STAND',roundId:id,expectedVersion:s.version,turnId:s.turn!.id});
    s=await state(id);
    await store.apply(accounts[0]!.token,{commandId:'bust',type:'HIT',roundId:id,expectedVersion:s.version,turnId:s.turn!.id});
    expect((await api.inject({url:`/api/results/${resultId}/dealer-snapshot`,headers:{cookie}})).json()).toEqual(snapshot.json());
    expect((await api.inject({url:'/api/me/rounds',headers:{cookie}})).json().items).toHaveLength(1);
  });
  it('P06/P08 outsiders including Admin cannot read another round or dealer snapshot',async()=>{
    const {accounts,store,id}=await setup();
    await inspect(store,accounts[0]!.token,id,accounts[1]!.id);
    const result=(await pool.query('SELECT id FROM round_results WHERE round_id=$1',[id])).rows[0];
    await auth.bootstrapAdmin({username:'owner',displayName:'Owner',password});
    const admin=await auth.login('owner',password,'admin-ip');
    const api=await http(),cookie=`__Host-xi_dach_session=${admin.token}`;
    expect((await api.inject({url:`/api/rounds/${id}`,headers:{cookie}})).statusCode).toBe(404);
    expect((await api.inject({url:`/api/results/${result.id}/dealer-snapshot`,headers:{cookie}})).statusCode).toBe(403);
    expect((await api.inject({url:'/api/me/rounds',headers:{cookie}})).json().items).toEqual([]);
  });
});

describe('PostgreSQL round state and transactional ledger',()=>{
  it('persists initial special results with equal/opposite entries immediately',async()=>{
    const {accounts,id,reply}=await setup(['10','8'],[['A','K']]);
    expect(reply.phase).toBe('COMPLETED');
    expect((await auth.me(accounts[1]!.token)).balance).toBe('7');
    expect((await auth.me(accounts[0]!.token)).balance).toBe('-7');
    expect((await counts()).ledger_entries).toBe(2);
    expect((await state(id)).results[0]?.stage).toBe('INITIAL');
    expect((await pool.query('SELECT state,active_round_id FROM game_table')).rows[0]).toEqual({state:'IDLE',active_round_id:null});
  });
  it('L03 push stores result without zero ledger entries',async()=>{
    const {id}=await setup(['A','Q'],[['A','J']]);
    expect((await state(id)).results[0]?.outcome).toBe('PUSH');
    expect((await counts()).ledger_entries).toBe(0);
    expect((await balances()).every(b=>b.balance==='0')).toBe(true);
  });
  it('L06/L07 concurrent duplicate HIT draws exactly once and conflicting payload is rejected',async()=>{
    const {accounts,store,id}=await setup(['10','8'],[['10','6']],['2']);
    const s=await state(id);
    const command={commandId:'hit-once',type:'HIT' as const,roundId:id,expectedVersion:s.version,turnId:s.turn!.id};
    const responses=await Promise.all([store.apply(accounts[1]!.token,command),store.apply(accounts[1]!.token,command)]);
    expect(responses[0]).toEqual(responses[1]);expect((await state(id)).deckCursor).toBe(s.deckCursor+1);
    expect((await state(id)).log.filter(l=>l.type==='HIT')).toHaveLength(1);
    await expect(store.apply(accounts[1]!.token,{...command,type:'STAND'})).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'});
  });
  it('L08/L10 duplicate settlement and retry after lost response do not pay twice',async()=>{
    const {accounts,store,id}=await setup();
    const s=await state(id);
    const command={commandId:'settle-once',type:'INSPECT' as const,roundId:id,expectedVersion:s.version,playerUserId:accounts[1]!.id};
    const responses=await Promise.all([store.apply(accounts[0]!.token,command),store.apply(accounts[0]!.token,command)]);
    expect(responses[0]).toEqual(responses[1]);
    expect(await new GameStore(pool,{clock:()=>clock}).apply(accounts[0]!.token,command)).toEqual(responses[0]);
    expect((await counts()).round_results).toBe(1);expect((await counts()).ledger_entries).toBe(2);
    expect((await auth.me(accounts[1]!.token)).balance).toBe('-7');
  });
  it('L09 actual database failure after result insert rolls back state, ledger, outbox and receipt',async()=>{
    const {accounts,store,id}=await setup();
    const before={state:await state(id),counts:await counts(),balances:await balances()};
    await pool.query(`CREATE FUNCTION test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'TEST_FAILURE'; END $$;
      CREATE TRIGGER test_fail BEFORE INSERT ON ledger_entries FOR EACH ROW EXECUTE FUNCTION test_fail()`);
    await expect(inspect(store,accounts[0]!.token,id,accounts[1]!.id)).rejects.toThrow('TEST_FAILURE');
    expect({state:await state(id),counts:await counts(),balances:await balances()}).toEqual(before);
    await pool.query('DROP TRIGGER test_fail ON ledger_entries');
    expect((await inspect(store,accounts[0]!.token,id,accounts[1]!.id)).phase).toBe('COMPLETED');
  });
  it('database rejects direct balance tampering and audit mutation',async()=>{
    const {accounts,store,id}=await setup();
    await expect(pool.query('UPDATE accounts SET balance=100 WHERE user_id=$1',[accounts[1]!.id])).rejects.toThrow('BALANCE_MISMATCH');
    await inspect(store,accounts[0]!.token,id,accounts[1]!.id);
    await expect(pool.query('UPDATE ledger_entries SET delta=1')).rejects.toThrow('AUDIT_IMMUTABLE');
    await expect(pool.query('DELETE FROM round_results')).rejects.toThrow('AUDIT_IMMUTABLE');
  });
  it('database cannot commit a winning result without its ledger posting',async()=>{
    const {accounts,id}=await setup();
    await expect(pool.query(`INSERT INTO round_results(id,round_id,player_user_id,dealer_user_id,wager,outcome,reason_code,private_snapshot,settled_at)
      VALUES($1,$2,$3,$4,7,'WIN','PLAYER_HIGHER_SCORE','{}',clock_timestamp())`,[randomUUID(),id,accounts[1]!.id,accounts[0]!.id])).rejects.toThrow('RESULT_POSTING_MISMATCH');
    expect((await counts()).round_results).toBe(0);
  });
  it('database rejects one-sided ledger transaction at COMMIT',async()=>{
    const {accounts,id}=await setup(['A','Q'],[['A','J']]);
    const row=(await pool.query('SELECT id FROM round_results WHERE round_id=$1',[id])).rows[0];
    const period=(await pool.query('SELECT current_period_id FROM game_table')).rows[0].current_period_id;
    await expect(transaction(pool,async client=>{
      const tx=randomUUID();
      await client.query("INSERT INTO ledger_transactions(id,period_id,kind,round_result_id) VALUES($1,$2,'ROUND_RESULT',$3)",[tx,period,row.id]);
      await client.query('UPDATE accounts SET balance=1 WHERE user_id=$1',[accounts[1]!.id]);
      await client.query('INSERT INTO ledger_entries(id,transaction_id,user_id,delta,balance_after) VALUES($1,$2,$3,1,1)',[randomUUID(),tx,accounts[1]!.id]);
    })).rejects.toThrow('LEDGER_IMBALANCE');
    expect((await counts()).ledger_transactions).toBe(0);expect((await balances()).every(b=>b.balance==='0')).toBe(true);
  });
  it('only one start wins and a retry does not create a second round',async()=>{
    const accounts=await users();const store=new GameStore(pool,{clock:()=>clock,deckFactory:()=>deckFor(['10','7'],[['10','6']])});
    const command={commandId:'start',expectedTableVersion:'0',players:accounts.map((u,i)=>({userId:u.id,seat:i,wager:i===0?null:7}))};
    const same=await Promise.all([store.startTrustedRound(accounts[0]!.token,command),store.startTrustedRound(accounts[0]!.token,command)]);
    expect(same[0]).toEqual(same[1]);expect((await counts()).rounds).toBe(1);
    await expect(store.startTrustedRound(accounts[0]!.token,{...command,commandId:'another-start'})).rejects.toMatchObject({code:'ROUND_IN_PROGRESS'});
  });
  it('concurrent inspections with different command IDs settle a player only once',async()=>{
    const {accounts,store,id}=await setup(['10','7'],[['10','6'],['9','9']]);const s=await state(id);
    const command={type:'INSPECT' as const,roundId:id,expectedVersion:s.version,playerUserId:accounts[1]!.id};
    const replies=await Promise.all(['a','b'].map(commandId=>store.apply(accounts[0]!.token,{...command,commandId})));
    expect(replies.filter(r=>r.changed)).toHaveLength(1);
    expect(replies.find(r=>!r.changed)?.error).toBe('STALE_STATE');
    expect((await counts()).round_results).toBe(1);expect((await counts()).ledger_entries).toBe(2);
  });
  it('L15 invalid action records no new state, cards, money or outbox event',async()=>{
    const {accounts,store,id}=await setup(['10','8'],[['10','5']]);const s=await state(id),before=await counts();
    const reply=await store.apply(accounts[1]!.token,{commandId:'bad-stand',type:'STAND',roundId:id,expectedVersion:s.version,turnId:s.turn!.id});
    expect(reply).toMatchObject({changed:false,error:'UNDERAGE_CANNOT_STAND'});
    expect(await state(id)).toEqual(s);
    expect((await counts()).outbox_events).toBe(before.outbox_events);expect((await counts()).ledger_entries).toBe(0);
  });
  it('A07 revoked session cannot mutate the round',async()=>{
    const {accounts,store,id}=await setup();const s=await state(id);
    await auth.login(accounts[1]!.username,password,'new-ip');
    await expect(store.apply(accounts[1]!.token,{commandId:'old-token',type:'HIT',roundId:id,expectedVersion:s.version,turnId:s.turn!.id})).rejects.toMatchObject({code:'AUTH_REQUIRED'});
    expect(await state(id)).toEqual(s);
  });
});

describe('Recovery, deadline and reversals',()=>{
  it('A11 abort only reverses its own round and a negative balance may bet again',async()=>{
    const {accounts,store,id}=await setup(['10','7'],[['10','6'],['9','9']]);
    await inspect(store,accounts[0]!.token,id,accounts[1]!.id,'first');
    await inspect(store,accounts[0]!.token,id,accounts[2]!.id,'second');
    const prior=await balances();expect((await auth.me(accounts[1]!.token)).balance).toBe('-7');
    const version=(await pool.query('SELECT version FROM game_table')).rows[0].version;
    const next=await store.startTrustedRound(accounts[0]!.token,{commandId:'next-round',expectedTableVersion:version,players:accounts.map((a,i)=>({userId:a.id,seat:i,wager:i===0?null:10}))});
    await inspect(store,accounts[0]!.token,next.roundId,accounts[1]!.id,'early-next');
    expect((await auth.me(accounts[1]!.token)).balance).toBe('-17');
    await store.abort(next.roundId,'test-abort');expect(await balances()).toEqual(prior);
  });
  it('L11 restores the same deck/turn/deadline after creating a new service',async()=>{
    const {accounts,store,id}=await setup(['10','8'],[['10','6']],['2']);const s=await state(id);
    await store.apply(accounts[1]!.token,{commandId:'hit',type:'HIT',roundId:id,expectedVersion:s.version,turnId:s.turn!.id});
    const saved=await state(id);clock+=10_000;
    expect(await new GameStore(pool,{clock:()=>clock}).recover()).toBe('RESTORED');
    expect(await state(id)).toEqual(saved);
  });
  it('L12 overdue recovery advances timeout once; old callback does nothing',async()=>{
    const {id,store}=await setup(['10','8'],[['10','5']],['2']);const saved=await state(id);clock=saved.turn!.deadlineAt;
    expect(await new GameStore(pool,{clock:()=>clock}).recover()).toBe('TIMED_OUT');
    const next=await state(id);expect(next.deckCursor).toBe(saved.deckCursor+1);
    expect((await store.timeout(id,saved.turn!.id))?.changed).toBe(false);expect(await state(id)).toEqual(next);
  });
  it('late user request commits timeout even though response is TURN_EXPIRED',async()=>{
    const {accounts,store,id}=await setup(['10','8'],[['10','5']],['2']);const s=await state(id);clock=s.turn!.deadlineAt;
    const command={commandId:'late',type:'HIT' as const,roundId:id,expectedVersion:s.version,turnId:s.turn!.id};
    const reply=await store.apply(accounts[1]!.token,command);
    expect(reply).toMatchObject({changed:true,error:'TURN_EXPIRED'});
    expect((await state(id)).turn?.userId).toBe(accounts[0]!.id);
    expect(await store.apply(accounts[1]!.token,command)).toEqual(reply);
  });
  it('L13/L14 corrupt snapshot aborts, compensates early result once and preserves audit',async()=>{
    const {accounts,store,id}=await setup(['10','7'],[['10','6'],['9','9']]);
    await inspect(store,accounts[0]!.token,id,accounts[1]!.id);
    expect((await auth.me(accounts[1]!.token)).balance).toBe('-7');
    await pool.query("UPDATE rounds SET state_private=jsonb_set(state_private,'{deckCursor}','51') WHERE id=$1",[id]);
    expect(await store.recover()).toBe('ABORTED');
    expect((await balances()).every(b=>b.balance==='0')).toBe(true);
    expect((await counts()).round_results).toBe(1);expect((await counts()).ledger_transactions).toBe(2);
    await store.abort(id,'retry');expect((await counts()).ledger_transactions).toBe(2);
    expect((await pool.query('SELECT phase,abort_reason FROM rounds WHERE id=$1',[id])).rows[0]).toEqual({phase:'ABORTED',abort_reason:'RECOVERY_INVALID'});
    expect(await store.recover()).toBe('IDLE');
  });
  it('abort reversal failure leaves active round and prior balances untouched',async()=>{
    const {accounts,store,id}=await setup(['10','7'],[['10','6'],['9','9']]);await inspect(store,accounts[0]!.token,id,accounts[1]!.id);
    const before=await balances();
    await pool.query(`CREATE FUNCTION fail_reversal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.kind='ROUND_REVERSAL' THEN RAISE EXCEPTION 'REVERSAL_FAILURE'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fail_reversal BEFORE INSERT ON ledger_transactions FOR EACH ROW EXECUTE FUNCTION fail_reversal()`);
    await expect(store.abort(id,'test')).rejects.toThrow('REVERSAL_FAILURE');
    expect(await balances()).toEqual(before);expect((await pool.query('SELECT state FROM game_table')).rows[0].state).toBe('PLAYING');
    await pool.query('DROP TRIGGER fail_reversal ON ledger_transactions');await store.abort(id,'test');
    expect((await balances()).every(b=>b.balance==='0')).toBe(true);
  });
});
