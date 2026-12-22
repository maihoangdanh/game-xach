import { beforeAll, afterAll, beforeEach, afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import type { FastifyInstance } from 'fastify';
import { createDeck } from '@xi-dach/game-engine';
import type { Rank, RoundState } from '@xi-dach/game-engine';
import { startTestPostgres } from './postgres.ts';
import { migrate } from '../src/database.ts';
import { AuthService } from '../src/auth.ts';
import { buildApp } from '../src/app.ts';
import { tableSnapshot } from '../src/projection.ts';
import type { CommandAck } from '../src/live-contracts.ts';

type Snapshot=Awaited<ReturnType<typeof tableSnapshot>> & {eventId:string};
interface Person {id:string;username:string;token:string;socket:Socket;snapshot:Snapshot|null;events:{type:string;data:unknown}[]}
let pg:Awaited<ReturnType<typeof startTestPostgres>>,pool:Pool,app:FastifyInstance,schema:string,url:string;
let now:number,clock:()=>number,auth:AuthService;
let people:Person[]=[];
let desiredDeck:()=>ReturnType<typeof createDeck>;
const origin='http://localhost:3000',password='realtime-test-password';
beforeAll(async()=>{pg=await startTestPostgres();},120_000);
afterAll(async()=>{if(pg)await pg.stop();},60_000);
beforeEach(async()=>{
  schema=`test_${randomUUID().replaceAll('-','')}`;
  await pg.admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString:pg.connectionString,options:`-c search_path=${schema}`,max:10});await migrate(pool);
  now=1_800_000_000_000;clock=()=>now;auth=new AuthService(pool,()=>clock());people=[];
  desiredDeck=()=>deck(['10','7'],[['10','6']]);
  await startApp();
},30_000);
afterEach(async()=>{
  for(const p of people)p.socket.disconnect();
  if(app)await app.close();if(pool)await pool.end();
  if(!/^test_[a-f0-9]{32}$/.test(schema))throw new Error('Unsafe schema');
  await pg.admin.query(`DROP SCHEMA ${schema} CASCADE`);
},30_000);
async function startApp(automaticTimers=false) {
  app=await buildApp({pool,origin,secureCookies:false,clock:()=>clock(),realtime:{automaticTimers,deckFactory:()=>desiredDeck()}});
  await app.listen({host:'127.0.0.1',port:0});
  const address=app.server.address();if(!address || typeof address==='string')throw new Error('No server port');
  url=`http://127.0.0.1:${address.port}`;
}
function deck(dealer:Rank[],players:Rank[][],draws:Rank[]=[]) {
  const pool=createDeck(),ranks:Rank[]=[];
  for(let pass=0;pass<2;pass++){for(const p of players)ranks.push(p[pass]!);ranks.push(dealer[pass]!);}
  ranks.push(...draws);
  return [...ranks.map(rank=>{const i=pool.findIndex(c=>c.rank===rank);if(i<0)throw new Error('Invalid fixture');return pool.splice(i,1)[0]!;}),...pool];
}
async function until(predicate:()=>boolean|Promise<boolean>,timeout=8_000) {
  const end=Date.now()+timeout;
  while(!(await predicate())){if(Date.now()>end)throw new Error('Condition timed out');await new Promise(r=>setTimeout(r,15));}
}
async function connect(user:{id:string;username:string;token:string},headers:Record<string,string>={}) {
  const socket=io(url,{transports:['websocket'],forceNew:true,reconnection:false,autoConnect:false,extraHeaders:{origin,cookie:`xi_dach_session=${user.token}`,...headers}});
  const p:Person={...user,socket,snapshot:null,events:[]};people.push(p);
  socket.onAny((type:string,data:unknown)=>{p.events.push({type,data});});
  socket.on('TABLE_UPDATED',(data:Snapshot)=>{p.snapshot=data;});
  const ready=new Promise<void>((resolve,reject)=>{socket.once('TABLE_UPDATED',()=>resolve());socket.once('connect_error',reject);});
  socket.connect();await ready;return p;
}
async function person(index=people.length) {
  const username=`player_${index}`;
  const user=await auth.register({username,displayName:`Người ${index}`,password},`ip-${index}`);
  const session=await auth.login(username,password,`ip-${index}`);return connect({...user,token:session.token});
}
async function sync(p:Person) {
  const result=await p.socket.timeout(8_000).emitWithAck('RESYNC');expect(result.ok).toBe(true);
  return p.snapshot!;
}
async function raw(p:Person,command:unknown):Promise<CommandAck> {
  return p.socket.timeout(8_000).emitWithAck('COMMAND',command);
}
async function send(p:Person,type:string,payload:unknown={},extra:Record<string,unknown>={}) {
  const snap=await sync(p);
  const command:Record<string,unknown>={commandId:randomUUID(),expectedTableVersion:snap.tableVersion,type,payload,...extra};
  if(['HIT','STAND','INSPECT'].includes(type)) {
    command.roundId=snap.round!.id;command.expectedRoundVersion=snap.round!.version;
    if(type!=='INSPECT')command.turnId=snap.round!.turn!.id;
  }
  const ack=await raw(p,command);if(p.socket.connected)await sync(p);return ack;
}
async function ok(p:Person,type:string,payload:unknown={},extra:Record<string,unknown>={}) {
  const reply=await send(p,type,payload,extra);expect(reply.ok,JSON.stringify(reply)).toBe(true);return reply;
}
async function join(count=2) {
  const result:Person[]=[];
  for(let i=0;i<count;i++){const p=await person(i);await ok(p,'JOIN_TABLE',{seatIndex:i});result.push(p);}
  await ok(result[0]!,'CLAIM_DEALER');return result;
}
async function ready(players:Person[]) {for(const p of players.slice(1)){await ok(p,'SET_WAGER',{amount:7});await ok(p,'SET_READY',{ready:true});}}
async function start(players:Person[]) {await ready(players);await ok(players[0]!,'START_ROUND');await Promise.all(players.map(sync));}
async function state():Promise<RoundState> {return (await pool.query('SELECT state_private FROM rounds ORDER BY started_at DESC LIMIT 1')).rows[0].state_private;}

describe('real Socket.IO authentication and lobby',()=>{
  it('rejects missing session, forged origin and expired session at handshake',async()=>{
    for(const headers of [{origin,cookie:''},{origin:'http://evil.example',cookie:''}]) {
      const socket=io(url,{transports:['websocket'],reconnection:false,autoConnect:false,extraHeaders:headers});
      const failure=new Promise<void>(resolve=>socket.once('connect_error',()=>resolve()));socket.connect();await failure;expect(socket.connected).toBe(false);socket.disconnect();
    }
    const p=await person();await app.close();await startApp();now+=8*24*60*60*1000;
    await expect(connect(p)).rejects.toThrow();
  });
  it('A04: seats 0–7 only, no duplicate seat/account, ninth player rejected',async()=>{
    const players=await join(8),ninth=await person(8);
    expect((await send(ninth,'JOIN_TABLE',{seatIndex:0})).error?.code).toBe('TABLE_FULL');
    expect((await send(players[1]!,'JOIN_TABLE',{seatIndex:7})).error?.code).toBe('ALREADY_SEATED');
    expect((await raw(ninth,{commandId:'invalid',expectedTableVersion:ninth.snapshot!.tableVersion,type:'JOIN_TABLE',payload:{seatIndex:8}})).error?.code).toBe('INVALID_INPUT');
    expect((await pool.query('SELECT count(*) n FROM seats')).rows[0].n).toBe('8');
  },30_000);
  it('A08/A09/A10/A12: start requires 2 people, bets and ready; changing bet clears ready',async()=>{
    const [dealer]=await join(1);
    expect((await send(dealer!,'START_ROUND')).error?.code).toBe('NOT_ENOUGH_PLAYERS');
    const p=await person(1);await ok(p,'JOIN_TABLE',{seatIndex:1});
    expect((await send(dealer!,'START_ROUND')).error?.code).toBe('NOT_READY');
    expect((await send(p,'SET_READY',{ready:true})).error?.code).toBe('INVALID_WAGER');
    for(const amount of [0,11,1.5])expect((await send(p,'SET_WAGER',{amount})).error?.code).toBe('INVALID_INPUT');
    await ok(p,'SET_WAGER',{amount:10});await ok(p,'SET_READY',{ready:true});await ok(p,'SET_WAGER',{amount:7});
    expect(p.snapshot!.seats.find(s=>s.userId===p.id)?.ready).toBe(false);
    expect((await send(dealer!,'START_ROUND')).error?.code).toBe('NOT_READY');
  });
  it('A14/A16/A17: dealer handover requires approval and acceptance; roster change cancels request',async()=>{
    const [d,p]=await join();await ready([d!,p!]);
    const request=await ok(p!,'REQUEST_DEALER');const transferId=(request.result as {transferId:string}).transferId;
    expect((await send(p!,'ACCEPT_DEALER_TRANSFER',{transferId})).error?.code).toBe('INVALID_TRANSFER');
    expect((await send(p!,'APPROVE_DEALER_TRANSFER',{transferId})).error?.code).toBe('DEALER_REQUIRED');
    await ok(d!,'APPROVE_DEALER_TRANSFER',{transferId});await ok(p!,'ACCEPT_DEALER_TRANSFER',{transferId});
    expect(p!.snapshot!.dealerUserId).toBe(p!.id);expect(p!.snapshot!.seats.every(s=>!s.ready)).toBe(true);
    const second=await ok(d!,'REQUEST_DEALER');const old=(second.result as {transferId:string}).transferId;
    const outsider=await person(2);await ok(outsider,'JOIN_TABLE',{seatIndex:2});
    expect((await send(p!,'APPROVE_DEALER_TRANSFER',{transferId:old})).error?.code).toBe('INVALID_TRANSFER');
    expect((await send(d!,'CLAIM_DEALER')).error?.code).toBe('DEALER_ALREADY_ASSIGNED');
  });
  it('simultaneous claim and join commands serialize and reject stale versions',async()=>{
    const d=await person(0),p=await person(1);await ok(d,'JOIN_TABLE',{seatIndex:0});await ok(p,'JOIN_TABLE',{seatIndex:1});
    const snap=await sync(d);await sync(p);
    const replies=await Promise.all([d,p].map(person=>raw(person,{commandId:randomUUID(),type:'CLAIM_DEALER',expectedTableVersion:snap.tableVersion,payload:{}})));
    expect(replies.filter(r=>r.ok)).toHaveLength(1);expect(replies.find(r=>!r.ok)?.error?.code).toBe('STALE_STATE');
    const [a,b]=await Promise.all([person(2),person(3)]);const version=(await sync(a)).tableVersion;
    const joins=await Promise.all([a,b].map(person=>raw(person,{commandId:randomUUID(),type:'JOIN_TABLE',expectedTableVersion:version,payload:{seatIndex:2}})));
    expect(joins.filter(r=>r.ok)).toHaveLength(1);expect((await pool.query('SELECT count(*) n FROM seats')).rows[0].n).toBe('3');
  });
  it('replayed lobby command returns same receipt and cannot change payload',async()=>{
    const p=await person();const command={commandId:'same-command',type:'JOIN_TABLE',expectedTableVersion:p.snapshot!.tableVersion,payload:{seatIndex:1}};
    const first=await raw(p,command),second=await raw(p,command);expect(second).toEqual(first);
    expect((await raw(p,{...command,payload:{seatIndex:2}})).error?.code).toBe('IDEMPOTENCY_CONFLICT');
    expect((await pool.query('SELECT count(*) n FROM seats')).rows[0].n).toBe('1');
  });
});

describe('live rounds and privacy',()=>{
  it('release rehearsal: eight sockets complete four rounds and close two independent periods', async () => {
    expect((await app.inject('/api/health')).json()).toEqual({ status: 'ok' });
    const players = await join(8);
    const admin = await auth.bootstrapAdmin({ username: 'release_admin', displayName: 'Admin', password });
    const session = await auth.login(admin.username, password, 'release-admin');
    const headers = { origin, cookie: `xi_dach_session=${session.token}` };
    const previousRecords: string[] = [];
    let dealer = players[0]!;
    const http = (path: string, payload: object) =>
      app.inject({ method: 'POST', url: path, headers, payload });

    for (let period = 1; period <= 2; period++) {
      const children = players.filter(player => player.id !== dealer.id);
      for (let round = 0; round < 2; round++) {
        now += 11_000;
        await app.live!.tick();
        const wins = round === 0;
        desiredDeck = () => wins
          ? deck(['J','7'], [['10','8'],['10','8'],['10','8'],['9','9'],['9','9'],['K','8'],['A','7']])
          : deck(['K','7'], [['10','6'],['10','6'],['10','6'],['10','6'],['9','7'],['9','7'],['9','7']]);
        for (const child of children) {
          await ok(child, 'SET_WAGER', { amount: wins ? 7 : 3 });
          await ok(child, 'SET_READY', { ready: true });
        }
        await ok(dealer, 'START_ROUND');
        const active = await state();
        expect(active.players).toHaveLength(8);
        const rejected = await http('/api/admin/settlement-previews', {});
        expect(rejected.json()).toMatchObject({ error: { code: 'ROUND_IN_PROGRESS' } });

        if (period === 1 && wins) {
          const index = players.findIndex(player => player.id === active.turn!.userId);
          const before = players[index]!;
          const hand = (await sync(before)).round!.players.find(player => player.userId === before.id)?.cards;
          before.socket.disconnect();
          await until(async () => (await pool.query('SELECT 1 FROM live_connections WHERE user_id=$1', [before.id])).rowCount === 0);
          const back = await connect(before);
          expect(back.snapshot!.round!.turn).toEqual(active.turn);
          expect(back.snapshot!.round!.players.find(player => player.userId === back.id)?.cards).toEqual(hand);
          players[index] = back;
          const childIndex = children.findIndex(child => child.id === back.id);
          children[childIndex] = back;
          now = active.turn!.deadlineAt;
          await app.live!.tick();
        }
        while ((await state()).turn) {
          const turn = (await state()).turn!;
          await ok(players.find(player => player.id === turn.userId)!, 'STAND');
        }
        const last = await state();
        expect(last.results).toHaveLength(7);
        expect(last.results.map(result => result.playerDelta)).toEqual(Array(7).fill(wins ? 7 : -3));
      }

      const previewResponse = await http('/api/admin/settlement-previews', {});
      expect(previewResponse.statusCode, previewResponse.body).toBe(200);
      const preview = previewResponse.json();
      expect(preview).toMatchObject({ completedRoundCount: 2, totalReceivable: '28', totalPayable: '28' });
      expect(preview.lines).toHaveLength(8);
      expect(preview.transfers).toHaveLength(7);
      expect(preview.transfers.every((transfer: { payerUserId: string; amount: string }) =>
        transfer.payerUserId === dealer.id && transfer.amount === '4')).toBe(true);

      const command = { commandId: randomUUID(), previewId: preview.previewId };
      const closed = await http('/api/admin/settlements', command);
      expect(closed.statusCode, closed.body).toBe(200);
      const record = closed.json();
      expect(record.dailySequence).toBe(period);
      expect((await http('/api/admin/settlements', command)).json()).toEqual(record);
      previousRecords.push(record.id);
      for (const player of players) {
        await until(() => player.events.some(event => event.type === 'PERIOD_CLOSED' &&
          (event.data as { settlementId: string }).settlementId === record.id));
        const snapshot = await sync(player);
        expect(snapshot.ownUser.balance).toBe('0');
        expect(snapshot.seats).toHaveLength(8);
        expect(snapshot.seats.every(seat => !seat.ready)).toBe(true);
        expect(snapshot.dealerUserId).toBe(dealer.id);
        const ownHistory = await app.inject({ url: '/api/me/settlements', headers: { cookie: `xi_dach_session=${player.token}` } });
        const own = ownHistory.json().items.find((item: { period: { id: string } }) => item.period.id === record.id);
        expect(own.line.net).toBe(player.id === dealer.id ? '-28' : '4');
        expect(own.transfers).toHaveLength(player.id === dealer.id ? 7 : 1);
        expect(own).not.toHaveProperty('lines');
      }
      if (period === 1) {
        now += 11_000;
        await app.live!.tick();
        const next = players[1]!;
        const request = await ok(next, 'REQUEST_DEALER');
        const { transferId } = request.result as { transferId: string };
        await ok(dealer, 'APPROVE_DEALER_TRANSFER', { transferId });
        await ok(next, 'ACCEPT_DEALER_TRANSFER', { transferId });
        dealer = next;
      }
    }
    expect(new Set(previousRecords).size).toBe(2);
    expect((await pool.query("SELECT count(*) AS n FROM rounds WHERE phase='COMPLETED'")).rows[0].n).toBe('4');
    expect((await pool.query("SELECT count(*) AS n FROM ledger_transactions WHERE kind='PERIOD_CLOSE'")).rows[0].n).toBe('2');
    expect((await pool.query('SELECT sum(balance) AS total FROM accounts')).rows[0].total).toBe('0');
    for (const player of players) {
      expect(JSON.stringify(player.events)).not.toMatch(/state_private|deckCursor|password_hash|token_hash/);
    }
  }, 120_000);

  it('all 8 live clients finish a round with seven winners and dealer -70',async()=>{
    desiredDeck=()=>deck(['10','5'],[['6','10'],['6','J'],['6','Q'],['6','K'],['7','9'],['7','9'],['8','8']],['K']);
    const players=await join(8);
    for(const p of players.slice(1)){await ok(p,'SET_WAGER',{amount:10});await ok(p,'SET_READY',{ready:true});}
    await ok(players[0]!,'START_ROUND');
    for(let i=0;i<8;i++){now=(await state()).turn!.deadlineAt;await app.live!.tick();}
    expect((await state()).phase).toBe('COMPLETED');
    expect((await sync(players[0]!)).ownUser.balance).toBe('-70');
    for(const p of players.slice(1))expect((await sync(p)).ownUser.balance).toBe('10');
    expect((await pool.query('SELECT sum(balance) total FROM accounts')).rows[0].total).toBe('0');
  },60_000);
  it('A05/A13/P01/P06: locks joining and handover; emits only own cards and no live data to waiting account',async()=>{
    const players=await join();const waiter=await person(2);await start(players);
    expect((await send(waiter,'JOIN_TABLE',{seatIndex:2})).error?.code).toBe('ROUND_IN_PROGRESS');
    expect((await send(players[1]!,'REQUEST_DEALER')).error?.code).toBe('ROUND_IN_PROGRESS');
    const a=await sync(players[0]!),b=await sync(players[1]!),outside=await sync(waiter);
    expect(a.round!.players.find(p=>p.userId===players[1]!.id)?.cards).toBeNull();
    expect(b.round!.players.find(p=>p.userId===players[0]!.id)?.cards).toBeNull();
    expect(b.round!.players.find(p=>p.userId===players[1]!.id)?.cards).toHaveLength(2);
    expect(outside.round).toBeNull();expect(outside.seats).toEqual([]);
    for(const peer of [...players,waiter])expect(JSON.stringify(peer.events)).not.toMatch(/deckCursor|dealerCards|state_private|password_hash|token_hash/);
    expect(waiter.events.filter(e=>e.type==='ROUND_UPDATED')).toHaveLength(0);
  });
  it('T15/T16/L06: concurrent hit and inspect settle once; retry never draws twice',async()=>{
    desiredDeck=()=>deck(['10','7'],[['10','6']],['4']);const [d,p]=await join();await start([d!,p!]);
    const snap=await sync(p!);await sync(d!);
    const hit={commandId:'hit',type:'HIT',expectedTableVersion:snap.tableVersion,roundId:snap.round!.id,expectedRoundVersion:snap.round!.version,turnId:snap.round!.turn!.id,payload:{}};
    const inspect={commandId:'inspect',type:'INSPECT',expectedTableVersion:snap.tableVersion,roundId:snap.round!.id,expectedRoundVersion:snap.round!.version,payload:{playerUserId:p!.id}};
    const replies=await Promise.all([raw(p!,hit),raw(d!,inspect)]);expect(replies.filter(r=>r.ok)).toHaveLength(1);
    const saved=await state();
    if(replies[0]!.ok){expect(await raw(p!,hit)).toEqual(replies[0]);await ok(d!,'INSPECT',{playerUserId:p!.id});}
    else expect(saved.deckCursor).toBe(4);
    expect((await pool.query('SELECT count(*) n FROM round_results')).rows[0].n).toBe('1');
    expect((await pool.query('SELECT sum(delta) n FROM ledger_entries')).rows[0].n).toBe('0');
  });
  it('T10/P05: inspecting early keeps dealer snapshot fixed when dealer later busts',async()=>{
    desiredDeck=()=>deck(['10','7'],[['10','6'],['9','9']],['8']);const [d,p,q]=await join(3);await start([d!,p!,q!]);
    await ok(d!,'INSPECT',{playerUserId:p!.id});await sync(p!);
    expect(p!.snapshot!.round!.players.find(v=>v.userId===d!.id)?.cards).toBeNull();
    expect(p!.snapshot!.round!.results[0]).not.toHaveProperty('reason');
    const resultId=(await pool.query('SELECT id FROM round_results WHERE player_user_id=$1',[p!.id])).rows[0].id;
    const response=await app.inject({url:`/api/results/${resultId}/dealer-snapshot`,headers:{cookie:`xi_dach_session=${p!.token}`}});
    await ok(q!,'STAND');await ok(d!,'HIT');
    expect((await app.inject({url:`/api/results/${resultId}/dealer-snapshot`,headers:{cookie:`xi_dach_session=${p!.token}`}})).json()).toEqual(response.json());
    expect(response.json().hand.score).toBe(17);expect((await state()).phase).toBe('COMPLETED');
  });
  it('A18: completed round resets ready and lets a new person join only afterward',async()=>{
    const [d,p]=await join(),waiter=await person(2);await start([d!,p!]);await ok(p!,'STAND');await ok(d!,'STAND');
    expect(d!.snapshot!.state).toBe('IDLE');expect(d!.snapshot!.seats.every(s=>!s.ready)).toBe(true);
    expect(d!.snapshot!.round!.phase).toBe('COMPLETED');await ok(waiter,'JOIN_TABLE',{seatIndex:2});
    expect(waiter.snapshot!.round).toBeNull();expect(d!.snapshot!.round!.results).toHaveLength(1);
  });
  it('initial special resolves through socket start without granting any draw turn',async()=>{
    desiredDeck=()=>deck(['10','8'],[['A','K']]);const [d,p]=await join();await start([d!,p!]);
    expect(p!.snapshot!.round!.phase).toBe('COMPLETED');expect(p!.snapshot!.ownUser.balance).toBe('7');
    expect(d!.snapshot!.ownUser.balance).toBe('-7');expect(p!.snapshot!.round!.turn).toBeNull();
  });
  it('quack remains hidden from the dealer until the player is inspected',async()=>{
    desiredDeck=()=>deck(['10','8'],[['10','6']],['9']);const [d,p]=await join();await start([d!,p!]);await ok(p!,'HIT');
    const dealerView=await sync(d!),playerView=await sync(p!);
    expect(dealerView.round!.players.find(v=>v.userId===p!.id)).toMatchObject({cards:null,hand:null,cardCount:3,status:'CLOSED'});
    expect(playerView.round!.players.find(v=>v.userId===p!.id)?.hand?.kind).toBe('BUST');
    await ok(d!,'INSPECT',{playerUserId:p!.id});expect((await sync(d!)).round!.players.find(v=>v.userId===p!.id)?.cards).toHaveLength(3);
  });
});

describe('disconnect, takeover and scheduler',()=>{
  it('A06: reconnect restores seat/hand/deadline, and idle disconnect releases seat',async()=>{
    const [d,p]=await join();await start([d!,p!]);const before=await state();p!.socket.disconnect();
    await until(async()=>(await pool.query('SELECT count(*) n FROM live_connections WHERE user_id=$1',[p!.id])).rows[0].n==='0');
    const again=await connect(p!);expect(again.snapshot!.round!.turn).toEqual(before.turn);
    expect(again.snapshot!.round!.players.find(v=>v.userId===p!.id)?.cards).toEqual(before.players.find(v=>v.userId===p!.id)!.cards);
    await ok(again,'STAND');await ok(d!,'STAND');again.socket.disconnect();
    await until(async()=>(await pool.query('SELECT count(*) n FROM seats WHERE user_id=$1',[p!.id])).rows[0].n==='0');
  });
  it('A07: replacing socket under same session keeps round; old disconnect cannot release new controller',async()=>{
    const [d,p]=await join();await start([d!,p!]);const replacement=await connect(p!);
    await until(()=>!p!.socket.connected);expect(p!.events.some(e=>e.type==='CONTROL_REVOKED')).toBe(true);
    expect((await pool.query('SELECT connection_id FROM live_connections WHERE user_id=$1',[p!.id])).rows[0].connection_id).toBe(replacement.socket.id);
    await ok(replacement,'STAND');await ok(d!,'STAND');
  });
  it('new HTTP login immediately revokes old live socket without losing its active seat',async()=>{
    const [d,p]=await join();await start([d!,p!]);
    const login=await app.inject({method:'POST',url:'/api/auth/login',headers:{origin},payload:{username:p!.username,password}});
    expect(login.statusCode).toBe(200);await until(()=>!p!.socket.connected);
    const token=decodeURIComponent(String(login.headers['set-cookie']).split(';')[0]!.split('=')[1]!);
    const replacement=await connect({...p!,token});expect(replacement.snapshot!.seats.find(s=>s.userId===p!.id)?.online).toBe(true);
    await expect(connect(p!)).rejects.toThrow();
  });
  it('A15: dealer leaves mid-round, timer finishes and dealer seat is released',async()=>{
    const [d,p]=await join();await start([d!,p!]);await ok(d!,'LEAVE_TABLE');
    expect((await send(d!,'INSPECT',{playerUserId:p!.id})).error?.code).toBe('LEFT_ROUND');
    await ok(p!,'STAND');now=(await state()).turn!.deadlineAt;await app.live!.tick();await sync(p!);
    expect(p!.snapshot!.state).toBe('IDLE');expect(p!.snapshot!.dealerUserId).toBeNull();
    expect(p!.snapshot!.seats.find(s=>s.userId===d!.id)).toBeUndefined();
    expect((await state()).phase).toBe('COMPLETED');
  });
  it('T17/T24: late command commits timeout; old callback and replay do not draw again',async()=>{
    desiredDeck=()=>deck(['10','8'],[['10','5']],['2']);const [d,p]=await join();await start([d!,p!]);const before=await state();
    now=before.turn!.deadlineAt;
    // Renew leases without processing a deadline; exercise the user-request deadline path.
    await app.live!.table.renew(p!.token,p!.socket.id!);await app.live!.table.renew(d!.token,d!.socket.id!);
    const command={commandId:'late',type:'HIT',expectedTableVersion:p!.snapshot!.tableVersion,roundId:before.id,expectedRoundVersion:before.version,turnId:before.turn!.id,payload:{}};
    const reply=await raw(p!,command);expect(reply.error?.code).toBe('TURN_EXPIRED');
    const after=await state();expect(after.deckCursor).toBe(before.deckCursor+1);expect(await raw(p!,command)).toEqual(reply);
    expect((await app.live!.game.timeout(before.id,before.turn!.id))?.changed).toBe(false);
  });
  it('real scheduled callback runs automatically at saved deadline',async()=>{
    await app.close();await startApp(true);const [d,p]=await join();await start([d!,p!]);const before=await state();
    const startWall=Date.now();clock=()=>before.turn!.deadlineAt-500+(Date.now()-startWall);
    await app.live!.tick();
    await until(()=>p!.snapshot?.round?.turn?.userId===d!.id);
    expect((await state()).players.find(v=>v.userId===p!.id)?.closeReason).toBe('STAND');
  });
  it('server restart restores live round and reconnect gives latest persisted snapshot',async()=>{
    const [d,p]=await join();await start([d!,p!]);const before=await state();
    await app.close();await startApp();const again=await connect(p!);
    expect(again.snapshot!.round!.id).toBe(before.id);expect(again.snapshot!.round!.turn).toEqual(before.turn);
    expect(again.snapshot!.seats.find(s=>s.userId===p!.id)?.seatIndex).toBe(1);
    const dealer=await connect(d!);await ok(again,'STAND');await ok(dealer,'STAND');
  });
  it('offline player is cleaned up after timeout ends the round; no new hand dealt on reconnect',async()=>{
    const [d,p]=await join();await start([d!,p!]);p!.socket.disconnect();
    await until(async()=>(await pool.query('SELECT count(*) n FROM live_connections WHERE user_id=$1',[p!.id])).rows[0].n==='0');
    now=(await state()).turn!.deadlineAt;await app.live!.tick();now=(await state()).turn!.deadlineAt;await app.live!.tick();
    const again=await connect(p!);expect(again.snapshot!.state).toBe('IDLE');expect(again.snapshot!.seats.find(s=>s.userId===p!.id)).toBeUndefined();
    expect(again.snapshot!.round!.phase).toBe('COMPLETED');expect((await pool.query('SELECT count(*) n FROM rounds')).rows[0].n).toBe('1');
    expect((await sync(d!)).seats.find(s=>s.userId===d!.id)).toBeDefined();
  });
});

describe('delivery and validation',()=>{
  it('another live server is rejected without clearing the first server seats',async()=>{
    const [d,p]=await join();
    await expect(buildApp({pool,origin,secureCookies:false,clock:()=>clock(),realtime:{automaticTimers:false}})).rejects.toMatchObject({code:'LIVE_SERVER_ALREADY_RUNNING'});
    expect((await sync(d!)).seats).toHaveLength(2);expect(p!.socket.connected).toBe(true);
  });
  it('rejects invented actor/deck, fake timeout and oversized action schema',async()=>{
    const p=await person();
    const base={commandId:'invalid',expectedTableVersion:p.snapshot!.tableVersion,type:'JOIN_TABLE',payload:{seatIndex:0}};
    for(const value of [{...base,actorUserId:randomUUID()},{...base,deck:[]},{...base,type:'TIMEOUT'},{...base,payload:{seatIndex:0,role:'ADMIN'}}])expect((await raw(p,value)).error?.code).toBe('INVALID_INPUT');
    expect((await pool.query('SELECT count(*) n FROM seats')).rows[0].n).toBe('0');
  });
  it('rate limits command flooding without affecting another player',async()=>{
    const p=await person(0),other=await person(1);let limited=false;
    for(let i=0;i<35;i++){const result=await raw(p,{});if(result.error?.code==='RATE_LIMITED')limited=true;}
    expect(limited).toBe(true);expect((await sync(other)).ownUser.id).toBe(other.id);
  });
  it('outbox records are marked only after publication and RESYNC gives authoritative versions',async()=>{
    const [d,p]=await join();await start([d!,p!]);await app.live!.tick();
    expect((await pool.query('SELECT count(*) n FROM outbox_events WHERE published_at IS NULL')).rows[0].n).toBe('0');
    const view=await sync(p!);const row=(await pool.query('SELECT version FROM game_table')).rows[0];expect(view.tableVersion).toBe(row.version);
    expect(view.round!.version).toBe((await state()).version);
    expect((await app.inject({url:'/api/table',headers:{cookie:`xi_dach_session=${p!.token}`}})).json().round.players.find((v:{userId:string})=>v.userId===d!.id).cards).toBeNull();
  });
  it('publication failure leaves retryable outbox rows and acknowledges committed action once',async()=>{
    const [,p]=await join();const view=await sync(p!);
    await pool.query(`CREATE FUNCTION fail_publish() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'TEST_PUBLISH_FAILURE'; END $$;
      CREATE TRIGGER fail_publish BEFORE UPDATE ON outbox_events FOR EACH ROW EXECUTE FUNCTION fail_publish()`);
    let acknowledgements=0;
    const response=await new Promise<CommandAck>(resolve=>p!.socket.emit('COMMAND',{commandId:'publish-fail',type:'SET_WAGER',expectedTableVersion:view.tableVersion,payload:{amount:9}},(ack:CommandAck)=>{acknowledgements++;resolve(ack);}));
    expect(response.ok).toBe(true);await sync(p!);expect(acknowledgements).toBe(1);
    expect(Number((await pool.query('SELECT count(*) n FROM outbox_events WHERE published_at IS NULL')).rows[0].n)).toBeGreaterThan(0);
    await pool.query('DROP TRIGGER fail_publish ON outbox_events');await app.live!.tick();
    expect((await pool.query('SELECT count(*) n FROM outbox_events WHERE published_at IS NULL')).rows[0].n).toBe('0');
    expect(p!.snapshot!.seats.find(s=>s.userId===p!.id)?.wager).toBe(9);
  });
});
