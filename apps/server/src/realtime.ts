import { randomUUID } from 'node:crypto';
import { Server } from 'socket.io';
import type { Socket } from 'socket.io';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import type { Card } from '@xi-dach/game-engine';
import { authenticate } from './auth.ts';
import { GameStore } from './game-store.ts';
import { TableStore } from './table-store.ts';
import { tableSnapshot } from './projection.ts';
import { parseCommand } from './live-contracts.ts';
import type { CommandAck } from './live-contracts.ts';
import { ensure, ServiceError } from './errors.ts';

interface Peer {socket:Socket;token:string;userId:string;windowAt:number;requests:number}
export interface RealtimeOptions {automaticTimers?:boolean;deckFactory?:()=>Card[]}
declare module 'fastify' { interface FastifyInstance { live?:RealtimeController } }

export class RealtimeController {
  readonly io:Server;readonly table:TableStore;readonly game:GameStore;
  private readonly pool:Pool;private readonly clock:()=>number;private readonly automaticTimers:boolean;
  private readonly peers=new Map<string,Peer>();
  private serial:Promise<void>=Promise.resolve();private queued=0;private closing=false;
  private heartbeat:ReturnType<typeof setInterval>|undefined;
  private deadline:ReturnType<typeof setTimeout>|undefined;
  private ticking:Promise<void>|undefined;
  private leader:PoolClient|undefined;
  private readonly cookieName:string;
  constructor(app:FastifyInstance,pool:Pool,origin:string,secureCookies:boolean,clock:()=>number,options:RealtimeOptions={}) {
    this.pool=pool;this.clock=clock;this.automaticTimers=options.automaticTimers!==false;
    this.cookieName=secureCookies?'__Host-xi_dach_session':'xi_dach_session';
    this.table=new TableStore(pool,clock);
    this.game=new GameStore(pool,{clock,...(options.deckFactory?{deckFactory:options.deckFactory}:{})});
    const handshakes=new Map<string,{at:number;count:number}>();
    this.io=new Server(app.server,{
      transports:['websocket'],
      serveClient:false,maxHttpBufferSize:8_192,pingInterval:5_000,pingTimeout:5_000,
      cors:{origin,credentials:true},
      allowRequest:(request,done)=>{
        const now=this.clock();
        for(const [key,value] of handshakes)if(now-value.at>=60_000)handshakes.delete(key);
        const ip=request.socket.remoteAddress??'unknown',bucket=handshakes.get(ip)??{at:now,count:0};
        bucket.count++;handshakes.set(ip,bucket);
        done(null,!this.closing && request.headers.origin===origin && bucket.count<=30 && handshakes.size<=1_000 && this.io.sockets.sockets.size<128);
      },
    });
    this.io.use((socket,next)=>{
      const token=app.parseCookie(socket.request.headers.cookie??'')[this.cookieName]??'';
      void authenticate(pool,token,clock()).then(()=>{socket.data.token=token;next();}).catch(()=>next(new Error('AUTH_REQUIRED')));
    });
    this.io.on('connection',socket=>{
      socket.on('disconnect',()=>{
        this.peers.delete(socket.id);
        if(!this.closing)void this.enqueue(async()=>{await this.table.disconnect(socket.id);await this.publish();await this.armDeadline();}).catch(()=>this.reportFailure());
      });
      socket.on('COMMAND',(raw:unknown,ack:unknown)=>{
        void this.enqueue(async()=>{
          let commandId='';
          try {
            const peer=this.peer(socket);this.rate(peer);
            const command=parseCommand(raw);commandId=command.commandId;
            let response:CommandAck;
            if(command.type==='START_ROUND') {
              const result=await this.game.startSeatedRound(peer.token,{commandId,expectedTableVersion:command.expectedTableVersion},socket.id);
              response={commandId,ok:!result.error,roundVersion:result.version,result,...(result.tableVersion?{tableVersion:result.tableVersion}:{}),...(result.error?{error:{code:result.error}}:{})};
            } else if(command.type==='HIT' || command.type==='STAND' || command.type==='INSPECT') {
              const result=await this.game.apply(peer.token,{type:command.type,commandId,roundId:command.roundId,expectedVersion:command.expectedRoundVersion,expectedTableVersion:command.expectedTableVersion,
                ...(command.type==='INSPECT'?{playerUserId:command.payload.playerUserId}:{turnId:command.turnId})},socket.id);
              response={commandId,ok:!result.error,roundVersion:result.version,result,...(result.tableVersion?{tableVersion:result.tableVersion}:{}),...(result.error?{error:{code:result.error}}:{})};
            } else response=await this.table.execute(peer.token,socket.id,command);
            // Commit already succeeded. Publication failures must not change the command's outcome.
            if(typeof ack==='function')ack(response);
            await this.publish().catch(()=>this.reportFailure());
            await this.armDeadline().catch(()=>this.reportFailure());
          } catch(error) {
            if(typeof ack==='function')ack({commandId,ok:false,error:{code:error instanceof ServiceError?error.code:'INTERNAL_ERROR'}});
            if(error instanceof ServiceError && ['AUTH_REQUIRED','CONTROL_REVOKED'].includes(error.code))await this.revoke(socket);
            else socket.emit('RESYNC_REQUIRED');
          }
        }).catch(()=>{if(typeof ack==='function')ack({commandId:'',ok:false,error:{code:'SERVER_BUSY'}});});
      });
      socket.on('RESYNC',(ack:unknown)=>{
        void this.enqueue(async()=>{
          try {const peer=this.peer(socket);this.rate(peer);await this.emitSnapshot(peer,`snapshot:${randomUUID()}`);if(typeof ack==='function')ack({ok:true});}
          catch(error){if(typeof ack==='function')ack({ok:false,error:{code:error instanceof ServiceError?error.code:'INTERNAL_ERROR'}});}
        }).catch(()=>{if(typeof ack==='function')ack({ok:false,error:{code:'SERVER_BUSY'}});});
      });
      void this.enqueue(async()=>{
        if(!socket.connected)return;
        const token=socket.data.token as string;
        const connected=await this.table.connect(token,socket.id);
        if(!socket.connected){await this.table.disconnect(socket.id);return;}
        const peer:Peer={socket,token,userId:connected.userId,windowAt:this.clock(),requests:0};
        this.peers.set(socket.id,peer);
        if(connected.previousConnectionId && connected.previousConnectionId!==socket.id) {
          const old=this.peers.get(connected.previousConnectionId);
          if(old)await this.revoke(old.socket);
        }
        await this.emitSnapshot(peer,`snapshot:${randomUUID()}`);await this.publish();await this.armDeadline();
      }).catch(()=>{socket.emit('CONTROL_REVOKED');socket.disconnect(true);});
    });
  }
  async start():Promise<void> {
    const leader=await this.pool.connect();
    const acquired=(await leader.query<{ok:boolean}>('SELECT pg_try_advisory_lock(hashtext(current_schema()),731403) AS ok')).rows[0]!.ok;
    if(!acquired){leader.release();throw new ServiceError('LIVE_SERVER_ALREADY_RUNNING',503);}
    this.leader=leader;
    leader.on('error',()=>{this.closing=true;clearInterval(this.heartbeat);clearTimeout(this.deadline);this.io.disconnectSockets(true);});
    await this.table.resetConnections();await this.game.recover();
    await this.publish();await this.armDeadline();
    if(this.automaticTimers){this.heartbeat=setInterval(()=>{void this.tick().catch(()=>this.reportFailure());},1_000);this.heartbeat.unref();}
  }
  private peer(socket:Socket):Peer {const peer=this.peers.get(socket.id);ensure(peer && socket.connected,'CONTROL_REVOKED',403);return peer;}
  private rate(peer:Peer) {
    const now=this.clock();if(now-peer.windowAt>=10_000){peer.windowAt=now;peer.requests=0;}
    ensure(++peer.requests<=30,'RATE_LIMITED',429);
  }
  private enqueue<T>(work:()=>Promise<T>):Promise<T> {
    if(this.closing || this.queued>=256)return Promise.reject(new ServiceError('SERVER_BUSY',503));
    this.queued++;
    const task=this.serial.then(work);
    this.serial=task.then(()=>{},()=>{}).finally(()=>{this.queued--;});
    return task;
  }
  private async revoke(socket:Socket) {
    this.peers.delete(socket.id);await this.table.disconnect(socket.id);
    socket.emit('CONTROL_REVOKED');socket.disconnect(true);
  }
  private async emitSnapshot(peer:Peer,eventId:string) {
    const snapshot=await tableSnapshot(this.pool,peer.token,this.clock());
    if(!peer.socket.connected)return;
    peer.socket.emit('TABLE_UPDATED',{eventId,...snapshot});
    if(snapshot.round)peer.socket.emit('ROUND_UPDATED',{eventId,tableVersion:snapshot.tableVersion,round:snapshot.round});
    peer.socket.emit('BALANCE_UPDATED',{eventId,balance:snapshot.ownUser.balance});
  }
  private async publish() {
    const events=(await this.pool.query<{id:string; type:string; private_payload:{
      settlementId:string; periodId:string; nextPeriodId:string
    }}>('SELECT id,type,private_payload FROM outbox_events WHERE published_at IS NULL ORDER BY created_at,id LIMIT 100')).rows;
    if(!events.length)return;
    const eventId=events.at(-1)!.id;
    for(const peer of [...this.peers.values()]) {
      try {
        await this.emitSnapshot(peer,eventId);
        for (const event of events.filter(item => item.type === 'PERIOD_CLOSED')) {
          const { settlementId, periodId, nextPeriodId } = event.private_payload;
          peer.socket.emit('PERIOD_CLOSED', { eventId: event.id, settlementId, periodId, nextPeriodId });
        }
      }
      catch(error) {if(error instanceof ServiceError && error.code==='AUTH_REQUIRED')await this.revoke(peer.socket);else throw error;}
    }
    await this.pool.query('UPDATE outbox_events SET published_at=clock_timestamp() WHERE id=ANY($1::uuid[])',[events.map(e=>e.id)]);
  }
  publishCommittedChanges(): void {
    void this.enqueue(() => this.publish()).catch(() => this.reportFailure());
  }
  private async nextTurn() {
    return (await this.pool.query<{id:string;turn:{id:string;deadlineAt:number}|null}>(`SELECT r.id,r.state_private->'turn' AS turn FROM game_table t JOIN rounds r ON r.id=t.active_round_id WHERE t.id=1 AND t.state='PLAYING'`)).rows[0];
  }
  private async armDeadline() {
    clearTimeout(this.deadline);
    if(!this.automaticTimers || this.closing)return;
    const next=await this.nextTurn();if(!next?.turn)return;
    const roundId=next.id,turnId=next.turn.id;
    this.deadline=setTimeout(()=>{
      void this.enqueue(async()=>{await this.game.timeout(roundId,turnId);await this.publish();await this.armDeadline();}).catch(()=>this.reportFailure());
    },Math.min(2_147_483_647,Math.max(0,next.turn.deadlineAt-this.clock())));
    this.deadline.unref();
  }
  tick():Promise<void> {
    if(this.ticking)return this.ticking;
    const pending=this.enqueue(async()=>{
      for(const peer of [...this.peers.values()]) {
        try {await this.table.renew(peer.token,peer.socket.id);}
        catch(error) {if(error instanceof ServiceError)await this.revoke(peer.socket);else throw error;}
      }
      await this.table.sweep();
      const next=await this.nextTurn();
      if(next?.turn && this.clock()>=next.turn.deadlineAt)await this.game.timeout(next.id,next.turn.id);
      await this.publish();await this.armDeadline();
    });
    this.ticking=pending;
    void pending.finally(()=>{this.ticking=undefined;}).catch(()=>{});
    return pending;
  }
  async revalidateUser(userId:string):Promise<void> {
    await this.enqueue(async()=>{
      for(const peer of [...this.peers.values()].filter(p=>p.userId===userId)) {
        try {await authenticate(this.pool,peer.token,this.clock());}
        catch(error){if(error instanceof ServiceError)await this.revoke(peer.socket);else throw error;}
      }
      await this.publish();
    });
  }
  private reportFailure(){for(const peer of this.peers.values())peer.socket.emit('RESYNC_REQUIRED');}
  async close():Promise<void> {
    this.closing=true;clearInterval(this.heartbeat);clearTimeout(this.deadline);
    await this.serial;
    this.io.disconnectSockets(true);this.peers.clear();
    try {if(this.leader)await this.table.resetConnections();}
    finally {
      await new Promise<void>(resolve=>this.io.close(()=>resolve()));
      if(this.leader){try{await this.leader.query('SELECT pg_advisory_unlock(hashtext(current_schema()),731403)');}finally{this.leader.release();this.leader=undefined;}}
    }
  }
}

export async function attachRealtime(app:FastifyInstance,pool:Pool,origin:string,secureCookies:boolean,clock:()=>number,options:RealtimeOptions) {
  const controller=new RealtimeController(app,pool,origin,secureCookies,clock,options);
  try {await controller.start();}catch(error){await controller.close().catch(()=>{});throw error;}
  app.decorate('live',controller);
  app.addHook('preClose',async()=>{await controller.close();});
  return controller;
}
