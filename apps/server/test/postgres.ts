import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, writeFile, unlink, rm, open, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { resolve, sep } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool } from 'pg';

export async function startTestPostgres() {
  const root=resolve('.test-data');
  await mkdir(root,{recursive:true});
  const directory=await mkdtemp(resolve(root,'pg-'));
  if(!resolve(directory).startsWith(root+sep)) throw new Error('Unsafe test database path');
  const socket=createServer();
  await new Promise<void>((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve);});
  const address=socket.address();
  if(!address || typeof address==='string') throw new Error('No test port');
  const port=address.port;
  await new Promise<void>((resolve,reject)=>socket.close(error=>error?reject(error):resolve()));
  const password=randomBytes(24).toString('hex');
  const messages:string[]=[];
  let stop:()=>Promise<void>;
  // Windows sandbox may not support os.userInfo(), used unconditionally by the wrapper.
  // Invoke the same packaged PostgreSQL binaries directly, with hidden windows and no shell.
  if(process.platform==='win32') {
    const bin=resolve('node_modules/@embedded-postgres/windows-x64/native/bin');
    const data=resolve(directory,'data'),pwfile=resolve(directory,'password');
    // PostgreSQL's Windows launcher may leave inherited pipe handles open in descendants.
    // Write stdout/stderr to a file and wait for the launcher exit, not pipe closure.
    const run=async(name:string,args:string[])=>{
      const logPath=resolve(directory,`${name}.log`),output=await open(logPath,'a');
      try {
        await new Promise<void>((resolve,reject)=>{
          const child=spawn(bin+sep+name+'.exe',args,{windowsHide:true,stdio:['ignore',output.fd,output.fd]});
          const timer=setTimeout(()=>{child.kill();reject(new Error(`${name} timed out`));},45_000);
          child.once('error',error=>{clearTimeout(timer);reject(error);});
          child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(new Error(`${name} exited ${code}`));});
        });
      } catch(error) {throw new Error(`${String(error)}\n${await readFile(logPath,'utf8')}`);}
      finally {await output.close();}
    };
    await writeFile(pwfile,password+'\n',{mode:0o600});
    try {await run('initdb',['-D',data,'--username=test_runner','--auth=scram-sha-256',`--pwfile=${pwfile}`,'--encoding=UTF8','--locale=C','--no-sync']);}
    finally {await unlink(pwfile);}
    try {await run('pg_ctl',['-D',data,'-l',resolve(directory,'postgres.log'),'-o',`-h 127.0.0.1 -p ${port}`,'-w','-t','20','start']);}
    catch(error){await run('pg_ctl',['-D',data,'-m','fast','-w','stop']).catch(()=>{});throw error;}
    stop=async()=>{
      await run('pg_ctl',['-D',data,'-m','fast','-w','-t','20','stop']);
      if(!resolve(directory).startsWith(root+sep))throw new Error('Unsafe cleanup path');
      await rm(directory,{recursive:true,force:true});
    };
  } else {
    const postgres=new EmbeddedPostgres({databaseDir:directory,user:'test_runner',password,port,persistent:false,authMethod:'scram-sha-256',createPostgresUser:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-h','127.0.0.1'],onLog:()=>{},onError:message=>messages.push(String(message))});
    try { await postgres.initialise(); await postgres.start(); }
    catch(error) { throw new Error(`Test PostgreSQL startup failed: ${String(error)} ${messages.join('\n')}`); }
    stop=()=>postgres.stop();
  }
  const connectionString=`postgresql://test_runner:${password}@127.0.0.1:${port}/postgres`;
  const admin=new Pool({connectionString});
  return {admin,connectionString,async stop(){await admin.end();await stop();}};
}
