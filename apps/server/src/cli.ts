import { createPool, migrate } from './database.ts';
import { AuthService } from './auth.ts';
import { buildApp } from './app.ts';
import { ensure } from './errors.ts';

async function main() {
  ensure(process.env.DATABASE_URL,'DATABASE_URL_REQUIRED',500);
  const pool=createPool(process.env.DATABASE_URL);
  const command=process.argv[2];
  if(command==='serve') {
    try {
      const app=await buildApp({pool,origin:process.env.APP_ORIGIN??'http://localhost:3000',secureCookies:process.env.COOKIE_SECURE!=='false',realtime:{}});
      app.addHook('onClose',async()=>{await pool.end();});
      await app.listen({host:process.env.HOST??'127.0.0.1',port:Number(process.env.PORT??3000)});
      console.log('API and Socket.IO listening; persisted round recovered.');
      for(const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,()=>{void app.close();});
    } catch(error) {await pool.end();throw error;}
    return;
  }
  try {
    if(command==='migrate') {await migrate(pool);console.log('Migrations complete.');}
    else if(command==='admin') {
      ensure(process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD,'ADMIN_CREDENTIALS_REQUIRED',400);
      const admin=await new AuthService(pool).bootstrapAdmin({username:process.env.ADMIN_USERNAME,password:process.env.ADMIN_PASSWORD,displayName:process.env.ADMIN_DISPLAY_NAME??process.env.ADMIN_USERNAME});
      console.log(`Admin created: ${admin.username}`);
    } else throw new Error('Use migrate, admin or serve');
  } finally {await pool.end();}
}
main().catch(error=>{console.error(error instanceof Error && 'code' in error ? error.code : 'Command failed; verify local database configuration.');process.exitCode=1;});
