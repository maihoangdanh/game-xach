import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import type { Pool } from 'pg';
import { AuthService } from './auth.ts';
import type { Registration } from './auth.ts';
import { HistoryService } from './history.ts';
import { SettlementService } from './settlement.ts';
import { ensure, ServiceError } from './errors.ts';
import { tableSnapshot } from './projection.ts';
import { attachRealtime } from './realtime.ts';
import type { RealtimeOptions } from './realtime.ts';

export async function buildApp(options: {pool:Pool;origin:string;secureCookies:boolean;clock?:()=>number;realtime?:RealtimeOptions}) {
  const origin=new URL(options.origin);
  ensure(origin.origin===options.origin,'INVALID_ORIGIN_CONFIG',500);
  ensure(options.secureCookies || (origin.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(origin.hostname)),'HTTPS_REQUIRED',500);
  const app=Fastify({logger:false,bodyLimit:8_192,trustProxy:false,ajv:{customOptions:{removeAdditional:false,coerceTypes:false}}});
  await app.register(cookie);
  const auth=new AuthService(options.pool,options.clock);
  const history=new HistoryService(options.pool,options.clock);
  const settlements=new SettlementService(options.pool,options.clock);
  const cookieName=options.secureCookies?'__Host-xi_dach_session':'xi_dach_session';
  const cookieOptions={httpOnly:true,secure:options.secureCookies,sameSite:'strict' as const,path:'/'};
  app.addHook('onRequest',async (request,reply)=>{
    reply.header('Cache-Control','no-store');
    reply.header('X-Content-Type-Options','nosniff');
    if (!['GET','HEAD','OPTIONS'].includes(request.method)) ensure(request.headers.origin===options.origin,'ORIGIN_FORBIDDEN',403);
  });
  app.setErrorHandler((error,request,reply)=>{
    const known=error instanceof ServiceError;
    const validation=typeof error==='object' && error!==null && 'validation' in error;
    const frameworkStatus=typeof error==='object' && error!==null && 'statusCode' in error && typeof error.statusCode==='number' ? error.statusCode : 500;
    const status=known?error.status:validation?400:frameworkStatus>=400 && frameworkStatus<500?frameworkStatus:500;
    // Never serialize raw PG errors, SQL, password hashes, request bodies or cookies.
    reply.code(status).send({error:{code:known?error.code:status<500?'INVALID_INPUT':'INTERNAL_ERROR'},requestId:request.id});
  });
  const stringSchema={type:'string',minLength:1,maxLength:128};
  app.post<{Body:Registration}>('/api/auth/register',{schema:{body:{type:'object',additionalProperties:false,required:['username','displayName','password'],properties:{username:stringSchema,displayName:stringSchema,password:stringSchema}}}},async (request,reply)=>{
    const user=await auth.register(request.body,request.ip); reply.code(201); return user;
  });
  app.post<{Body:{username:string;password:string}}>('/api/auth/login',{schema:{body:{type:'object',additionalProperties:false,required:['username','password'],properties:{username:stringSchema,password:stringSchema}}}},async(request,reply)=>{
    const result=await auth.login(request.body.username,request.body.password,request.ip);
    await app.live?.revalidateUser(result.user.id);
    reply.setCookie(cookieName,result.token,{...cookieOptions,expires:new Date(result.expiresAt)});
    return result.user;
  });
  app.post('/api/auth/logout',async(request,reply)=>{
    const token=request.cookies[cookieName]??'',user=await auth.me(token);
    await auth.logout(token);await app.live?.revalidateUser(user.id);reply.clearCookie(cookieName,cookieOptions); reply.code(204).send();
  });
  app.get('/api/me',request=>auth.me(request.cookies[cookieName]??''));
  app.get('/api/health', async (_request, reply) => {
    try {
      const result = await options.pool.query(`
        SELECT 1 FROM game_table t JOIN periods p ON p.id=t.current_period_id
        WHERE t.id=1 AND t.state<>'RECOVERING' AND p.status='OPEN'`);
      if (result.rowCount === 1) return { status: 'ok' };
    } catch {
      // Operational probe exposes neither connection details nor raw database errors.
    }
    return reply.code(503).send({ status: 'unavailable' });
  });
  app.get('/api/table',request=>tableSnapshot(options.pool,request.cookies[cookieName]??'',(options.clock??Date.now)()));
  app.get<{Querystring:{cursor?:string}}>('/api/me/rounds',{schema:{querystring:{type:'object',additionalProperties:false,properties:{cursor:{type:'string',maxLength:100}}}}},request=>history.list(request.cookies[cookieName]??'',request.query.cursor));
  app.get<{Params:{id:string}}>('/api/rounds/:id',request=>history.detail(request.cookies[cookieName]??'',request.params.id));
  app.get<{Params:{id:string}}>('/api/results/:id/dealer-snapshot',request=>history.dealerSnapshot(request.cookies[cookieName]??'',request.params.id));
  const uuid = { type: 'string', pattern: '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' };
  const pageSchema = { querystring: { type: 'object', additionalProperties: false, properties: { cursor: uuid } } };
  app.post('/api/admin/settlement-previews', {
    schema: { body: { type: 'object', additionalProperties: false } },
  }, request => settlements.preview(request.cookies[cookieName] ?? ''));
  app.post<{ Body: { previewId: string; commandId: string } }>('/api/admin/settlements', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['previewId', 'commandId'],
      properties: { previewId: uuid, commandId: { type: 'string', pattern: '^[a-zA-Z0-9:_-]{1,128}$' } } } },
  }, async request => {
    const record = await settlements.close(request.cookies[cookieName] ?? '', request.body);
    app.live?.publishCommittedChanges();
    return record;
  });
  app.get<{ Querystring: { cursor?: string } }>('/api/admin/settlements', { schema: pageSchema },
    request => settlements.list(request.cookies[cookieName] ?? '', request.query.cursor));
  app.get<{ Params: { id: string } }>('/api/admin/settlements/:id', {
    schema: { params: { type: 'object', required: ['id'], properties: { id: uuid } } },
  }, request => settlements.detail(request.cookies[cookieName] ?? '', request.params.id));
  app.get<{ Querystring: { cursor?: string } }>('/api/me/settlements', { schema: pageSchema },
    request => settlements.mine(request.cookies[cookieName] ?? '', request.query.cursor));
  if(options.realtime)await attachRealtime(app,options.pool,options.origin,options.secureCookies,options.clock??Date.now,options.realtime);
  return app;
}
