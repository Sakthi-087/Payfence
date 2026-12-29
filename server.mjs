import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSubscription, today, nextRenewal } from './domain.mjs';
const root=dirname(fileURLToPath(import.meta.url)), kdf=promisify(scrypt);
const hash=x=>createHash('sha256').update(x).digest('hex');
const sessionTTL=30*86400000;
const assets={'/domain.mjs':['../domain.mjs','text/javascript; charset=utf-8'],'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/styles.css':['styles.css','text/css; charset=utf-8'],'/favicon.svg':['favicon.svg','image/svg+xml']};
const error=(status,message)=>Object.assign(Error(message),{status});
const cookie=(req)=> (req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('pf_session='))?.slice(11)||'';
async function passwordHash(password,salt){return (await kdf(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024})).toString('hex');}
function credentials(body){
  const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
  const password=typeof body.password==='string'?body.password:'';
  if(email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<12||password.length>128)throw error(400,'Enter a valid email and a password of 12–128 characters.');
  return {email,password};
}
async function body(req){
  if(!String(req.headers['content-type']||'').startsWith('application/json'))throw error(415,'Use JSON.');
  let n=0; const parts=[];for await(const chunk of req){n+=chunk.length;if(n>262144)throw error(413,'Request is too large.');parts.push(chunk);}
  try{const value=JSON.parse(Buffer.concat(parts).toString());if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{throw error(400,'Invalid JSON.');}
}
export function createApp({dbPath=process.env.DB_PATH||resolve(root,'data/payfence.sqlite'),secure=process.env.NODE_ENV==='production',origin=process.env.APP_ORIGIN}={}){
  if(secure&&(!origin||!origin.startsWith('https://')))throw Error('Production requires an HTTPS APP_ORIGIN.');
  if(dbPath!==':memory:')mkdirSync(dirname(dbPath),{recursive:true});
  const db=new DatabaseSync(dbPath);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,password_hash TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS subscriptions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,payload TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS subscriptions_user ON subscriptions(user_id);`);
  const limits=new Map(); const limit=(key,max,window)=>{const now=Date.now();if(limits.size>5000)for(const [k,v] of limits)if(v.until<=now)limits.delete(k);if(limits.size>=10000&&!limits.has(key))throw error(429,'Try again shortly.');let v=limits.get(key);if(!v||v.until<=now)v={count:0,until:now+window};v.count++;limits.set(key,v);if(v.count>max)throw error(429,'Too many attempts. Try again later.');};
  const setSession=(res,id)=>{const token=randomBytes(32).toString('hex');db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token),id,Date.now()+sessionTTL);res.setHeader('Set-Cookie',`pf_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${sessionTTL/1000}${secure?'; Secure':''}`);};
  const clearSession=res=>res.setHeader('Set-Cookie',`pf_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure?'; Secure':''}`);
  const list=id=>db.prepare('SELECT id,payload FROM subscriptions WHERE user_id=?').all(id).map(x=>({id:x.id,...JSON.parse(x.payload)}));
  const server=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
    const reply=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
    try{
      const path=new URL(req.url,'http://localhost').pathname, method=req.method;
      if(method==='GET'&&assets[path]){const [file,type]=assets[path];res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache'});return res.end(readFileSync(resolve(root,'public',file)));}
      if(!path.startsWith('/api/'))throw error(404,'Not found.');
      if(!['GET','HEAD'].includes(method)){
        const expected=origin||`http://${req.headers.host}`;
        if(req.headers.origin!==expected)throw error(403,'Invalid request origin.');
      }
      const session=cookie(req);const user=session?db.prepare('SELECT users.id,users.email FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires>?').get(hash(session),Date.now()):null;
      if(path==='/api/session'&&method==='GET')return reply(200,{user:user||null});
      if((path==='/api/signup'||path==='/api/login')&&method==='POST'){
        limit('auth:'+req.socket.remoteAddress,12,15*60000);const {email,password}=credentials(await body(req));
        if(path.endsWith('signup')){
          const id=randomUUID(),salt=randomBytes(16).toString('hex'),secret=await passwordHash(password,salt);
          try{db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id,email,salt,secret);}catch(e){if(String(e.message).includes('UNIQUE'))throw error(409,'Unable to create account. Try signing in.');throw e;}
          setSession(res,id);return reply(201,{user:{id,email}});
        }
        const row=db.prepare('SELECT * FROM users WHERE email=?').get(email);
        const computed=await passwordHash(password,row?.salt||'00000000000000000000000000000000');
        if(!row||!timingSafeEqual(Buffer.from(computed,'hex'),Buffer.from(row.password_hash,'hex')))throw error(401,'Invalid email or password.');
        if(session)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash(session));
        setSession(res,row.id);return reply(200,{user:{id:row.id,email:row.email}});
      }
      if(!user)throw error(401,'Sign in to continue.');
      if(path==='/api/logout'&&method==='POST'){db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash(session));clearSession(res);return reply(200,{ok:true});}
      if(path==='/api/account'&&method==='DELETE'){const {password}=await body(req);if(typeof password!=='string'||password.length>128)throw error(400,'Enter your password.');const row=db.prepare('SELECT * FROM users WHERE id=?').get(user.id);const computed=await passwordHash(password,row.salt);if(!timingSafeEqual(Buffer.from(computed,'hex'),Buffer.from(row.password_hash,'hex')))throw error(401,'Incorrect password.');db.prepare('DELETE FROM users WHERE id=?').run(user.id);clearSession(res);return reply(200,{ok:true});}
      if(path==='/api/subscriptions'&&method==='GET')return reply(200,{items:list(user.id),today:today()});
      function validate(x){try{return validateSubscription(x);}catch(e){throw error(400,e.message);}}
      const count=()=>db.prepare('SELECT count(*) AS n FROM subscriptions WHERE user_id=?').get(user.id).n;
      const insert=(data)=>{const id=randomUUID();db.prepare('INSERT INTO subscriptions VALUES(?,?,?)').run(id,user.id,JSON.stringify(data));return {id,...data};};
      if(path==='/api/subscriptions'&&method==='POST'){if(count()>=1000)throw error(409,'Subscription limit reached.');return reply(201,insert(validate(await body(req))));}
      if(path==='/api/import'&&method==='POST'){const {items}=await body(req);if(!Array.isArray(items)||!items.length||items.length>200||count()+items.length>1000)throw error(400,'Import 1–200 rows, up to 1,000 total.');const data=items.map(validate);db.exec('BEGIN');try{const result=data.map(insert);db.exec('COMMIT');return reply(201,{items:result});}catch(e){db.exec('ROLLBACK');throw e;}}
      const match=path.match(/^\/api\/subscriptions\/([a-f0-9-]+)$/);
      if(match){const id=match[1],existing=db.prepare('SELECT payload FROM subscriptions WHERE id=? AND user_id=?').get(id,user.id);if(!existing)throw error(404,'Subscription not found.');
        if(method==='DELETE'){db.prepare('DELETE FROM subscriptions WHERE id=? AND user_id=?').run(id,user.id);return reply(200,{ok:true});}
        if(method==='PUT'){const data=validate(await body(req));db.prepare('UPDATE subscriptions SET payload=? WHERE id=? AND user_id=?').run(JSON.stringify(data),id,user.id);return reply(200,{id,...data});}
      }
      throw error(404,'Not found.');
    }catch(e){if(!e.status)console.error(e.message);if(!res.headersSent)reply(e.status||500,{error:e.status?e.message:'Something went wrong.'});else res.end();}
  });
  server.requestTimeout=15000;server.headersTimeout=10000;
  server.on('close',()=>db.close());return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  createApp().listen(Number(process.env.PORT)||4000,process.env.HOST||'127.0.0.1',()=>console.log('PayFence listening on port '+(process.env.PORT||4000)));
}
