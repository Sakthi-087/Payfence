// Consolidated release of the EXISTING private staging Worker. No production,
// real recipients, secret uploads, route changes or automated CAPTCHA solving.
import {spawnSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {parseEnv} from 'node:util';
import {createClient} from '@supabase/supabase-js';
import {request} from '@playwright/test';
import {parseTarget,selectSecrets,verifyAccess,isAccessChallenge} from './configure-staging.mjs';
import {acquireAccessToken,assertEmptyProject,localBuildAssets} from './hosted-smoke.mjs';
import {validateTurnstileConfig,protectedRequest} from './turnstile-staging.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const usage='Usage: npm run release:verified-staging -- --confirm-verified-staging-release STAGING_WORKER_ORIGIN STAGING_PROJECT_REF CLOUDFLARE_ACCOUNT_ID [--verify-only]';
const verify=(ok,label)=>{if(!ok)throw Error('CHECK: '+label);console.log('PASS '+label);};
export function verifiedTarget(args){
 const [mode,origin,ref,account,retry,...extra]=args;
 if(mode!=='--confirm-verified-staging-release'||extra.length||(retry!==undefined&&retry!=='--verify-only'))throw Error(usage);
 try{return {...parseTarget(['--confirm-staging',origin,ref,account]),verifyOnly:retry==='--verify-only'};}
 catch{throw Error(usage);}
}
const sameKeys=(object,keys)=>object!==null&&typeof object==='object'&&!Array.isArray(object)&&Object.keys(object).sort().join(',')===[...keys].sort().join(',');
export function matchesBuild(local,hosted){
 const a=localBuildAssets(local).sort(),b=localBuildAssets(hosted).sort();
 return a.some(x=>x.endsWith('.js'))&&a.some(x=>x.endsWith('.css'))&&a.length===b.length&&a.every((x,i)=>x===b[i]);
}
export function matchesExport(data,email,expected,leadDays){
 if(!sameKeys(data,['formatVersion','exportedAt','account','subscriptions','preferences'])||data.formatVersion!==1||
  typeof data.exportedAt!=='string'||!Number.isFinite(Date.parse(data.exportedAt))||
  !sameKeys(data.account,['email'])||data.account.email!==email||
  !sameKeys(data.preferences,['emailReminders','leadDays'])||data.preferences.emailReminders!==false||data.preferences.leadDays!==leadDays||
  !Array.isArray(data.subscriptions)||data.subscriptions.length!==expected.length)return false;
 return expected.every(want=>data.subscriptions.some(item=>sameKeys(item,Object.keys(want))&&Object.entries(want).every(([k,v])=>item[k]===v)));
}
export function runChild(script,args,run=spawnSync){
 const r=run(process.execPath,[resolve(root,'scripts',script),...args],{cwd:root,stdio:'inherit'});
 if(r.error||r.status!==0)throw Error('CHECK: '+script+' did not complete. Resolve the reported issue before continuing.');
}
async function checkConfig(target,token){
 const res=await protectedRequest(target.origin,token,'config');
 verify(res.status===200,'Authenticated staging API reachable');
 validateTurnstileConfig(await res.json());
 console.log('PASS Real Turnstile configured; live email reminders disabled');
}
async function checkBuild(target,token){
 const local=readFileSync(resolve(root,'dist/staging/client/index.html'),'utf8');
 const res=await fetch(target.origin+'/',{headers:{'cf-access-token':token},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(30000)});
 verify(res.status===200,'Protected deployed page reachable');
 verify(matchesBuild(local,await res.text()),'Hosted asset fingerprints match the local staging build');
}
// All requests are exact same-origin URLs, with redirects disabled and separate
// in-memory cookie stores. No browser CAPTCHA is attempted in this API test.
export function scopedRequest(context,target,token){
 return async(path,method='GET',body,expectedEmail)=>{
  if(typeof path!=='string'||!/^\/[a-zA-Z0-9_/?=&%.-]+$/.test(path)||!path.startsWith('/api/'))throw Error('Unexpected staging API path.');
  const url=new URL(path,target.origin);
  if(url.origin!==target.origin||!url.pathname.startsWith('/api/'))throw Error('Unexpected staging API origin.');
  return context.fetch(url.href,{method,headers:{'cf-access-token':token,Origin:target.origin,...(expectedEmail?{'X-PayFence-Account':encodeURIComponent(expectedEmail)}:{})},
   ...(body!==undefined?{data:body}:{}),maxRedirects:0,timeout:30000});
 };
}
const sessionCookies=res=>res.headersArray().filter(h=>h.name.toLowerCase()==='set-cookie'&&/^pf_(access|refresh)=/i.test(h.value));
// Both signup and recovery links must survive ordinary GET previews. Only an
// explicit same-origin confirmation POST with the matching account can sign in.
export async function confirmEmailLink(api,target,email,tokenHash,type,log=verify){
 if(!['email','recovery'].includes(type)||typeof tokenHash!=='string'||!(/^[A-Za-z0-9_-]{1,1024}$/).test(tokenHash))throw Error('CHECK: Invalid disposable email link.');
 const recovery=type==='recovery',label=recovery?'Recovery':'Signup';
 log((await api('/api/session')).status()===401,label+' starts without a PayFence session');
 const path='/api/auth/confirm?'+new URLSearchParams({type,token_hash:tokenHash});
 for(let i=0;i<2;i++){
  const preview=await api(path);
  log(preview.status()===200&&preview.headers()['cache-control']==='no-store'&&sessionCookies(preview).length===0,label+' preview '+(i+1)+' establishes no session');
 }
 log((await api('/api/session')).status()===401,label+' previews leave the browser signed out');
 const confirmation=await api('/api/auth/confirm','POST',{type,token_hash:tokenHash,email});
 log(confirmation.status()===303&&confirmation.headers().location===target.origin+(recovery?'/?auth=recovery':'/?auth=confirmed'),label+' confirmation redirects correctly');
 const cookies=sessionCookies(confirmation);
 log(cookies.length===2&&cookies.every(h=>/HttpOnly/i.test(h.value)&&/Secure/i.test(h.value)&&/SameSite=Lax/i.test(h.value)),label+' issued secure session cookies');
 const session=await api('/api/session');
 log(session.status()===200&&(await session.json()).email===email,label+' session belongs to expected disposable account');
}
export async function rejectMismatchedRecovery(api,target,email,tokenHash,log=verify){
 if(typeof tokenHash!=='string'||!(/^[A-Za-z0-9_-]{1,1024}$/).test(tokenHash))throw Error('CHECK: Invalid disposable recovery link.');
 const result=await api('/api/auth/confirm','POST',{type:'recovery',token_hash:tokenHash,email});
 log(result.status()===303&&result.headers().location===target.origin+'/?auth=invalid'&&sessionCookies(result).length===0,'Mismatched recovery email cannot establish a session');
 log((await api('/api/session')).status()===401,'Mismatched recovery leaves browser signed out');
}
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const fixtureEmail=/^payfence-release-[ab]-[a-f0-9]{32}@example\.com$/;
async function cleanup(admin,accounts){
 const users=await admin.auth.admin.listUsers({page:1,perPage:100});
 if(users.error)throw Error();
 for(const account of accounts){
  const found=users.data.users.find(u=>u.email===account.email);
  if(!found)continue;
  if(!fixtureEmail.test(account.email)||(account.id&&account.id!==found.id))throw Error();
  const removed=await admin.auth.admin.deleteUser(found.id);
  if(removed.error)throw Error();
 }
 await assertEmptyProject(admin);
 console.log('PASS Disposable release fixtures removed; staging returned to empty');
}
async function privacySmoke(target,token,admin){
 await assertEmptyProject(admin);
 const marker=randomUUID().replaceAll('-','');
 const accounts=['a','b'].map(label=>({email:'payfence-release-'+label+'-'+marker+'@example.com',password:'Pf!'+randomBytes(24).toString('base64url')}));
 const entry={name:'Release test '+marker.slice(0,8),amount:1,currency:'INR',cycle:'monthly',category:'Software',nextDate:'2099-01-15',status:'active',review:false,notes:'Fictional test record'};
 const contexts=[];
 let fixturesStarted=false;
 async function confirm(account,api){
  fixturesStarted=true;
  const result=await admin.auth.admin.generateLink({type:'signup',email:account.email,password:account.password});
  account.id=result.data?.user?.id;
  verify(!result.error&&!!account.id&&!!result.data?.properties?.hashed_token,'Generated disposable signup link without sending email');
  await confirmEmailLink(api,target,account.email,result.data.properties.hashed_token,'email');
 }
 try{
  for(let i=0;i<2;i++)contexts.push(await request.newContext());
  const [a,b]=contexts.map(c=>scopedRequest(c,target,token));
  verify((await a('/api/account/export')).status()===401,'Access alone cannot export account data');
  await confirm(accounts[0],a);
  await confirm(accounts[1],b);
  const created=await a('/api/subscriptions','POST',entry,accounts[0].email);
  verify(created.status()===201,'Created fictional subscription through hosted Worker');
  const item=(await created.json()).item;
  verify(typeof item?.id==='string','Subscription identifier returned');
  verify((await a('/api/preferences','PUT',{emailReminders:false,leadDays:7},accounts[0].email)).status()===200,'Saved non-email preferences');
  const outA=await a('/api/account/export','GET',undefined,accounts[0].email);
  verify(outA.status()===200&&outA.headers()['cache-control']==='no-store'&&matchesExport(await outA.json(),accounts[0].email,[{...entry,id:item.id}],7),'Account A fresh JSON export includes only its own records and preferences');
  const outB=await b('/api/account/export','GET',undefined,accounts[1].email);
  verify(outB.status()===200&&outB.headers()['cache-control']==='no-store'&&matchesExport(await outB.json(),accounts[1].email,[],3),'Account B export cannot see A records or preferences');
  const stale=await b('/api/account/export','GET',undefined,accounts[0].email);
  verify(stale.status()===409&&(await stale.json()).code==='account_changed','Stale-account export rejected');
  verify((await b('/api/subscriptions','POST',entry,accounts[0].email)).status()===409,'Stale-account write rejected');
  verify((await b('/api/subscriptions/'+item.id,'DELETE',undefined,accounts[1].email)).status()===404,'Account B cannot delete A subscription');
  const after=await b('/api/account/export');
  verify(after.status()===200&&matchesExport(await after.json(),accounts[1].email,[],3),'Rejected actions did not create records for B');
  for(const api of [a,b]){
   const logout=await api('/api/auth/logout','POST');
   verify(logout.status()===200&&(await logout.json()).ok===true,'Disposable session signed out');
   verify((await api('/api/account/export')).status()===401,'Signed-out export denied');
  }
  // Generate links through the admin API only; no email or CAPTCHA bypass.
  // The mismatched test consumes a disposable link, so use a separate link
  // for the successful recovery of account A.
  const wrong=await admin.auth.admin.generateLink({type:'recovery',email:accounts[1].email});
  verify(!wrong.error&&!!wrong.data?.properties?.hashed_token,'Generated disposable mismatched-email recovery link without sending email');
  await rejectMismatchedRecovery(b,target,accounts[0].email,wrong.data.properties.hashed_token);
  const recovery=await admin.auth.admin.generateLink({type:'recovery',email:accounts[0].email});
  verify(!recovery.error&&!!recovery.data?.properties?.hashed_token,'Generated disposable recovery link without sending email');
  await confirmEmailLink(a,target,accounts[0].email,recovery.data.properties.hashed_token,'recovery');
  const updated=await a('/api/auth/password','POST',{password:'Pf!'+randomBytes(24).toString('base64url')},accounts[0].email);
  verify(updated.status()===200&&(await updated.json()).ok===true,'Recovered disposable account can update password');
  const logout=await a('/api/auth/logout','POST');
  verify(logout.status()===200&&(await logout.json()).ok===true,'Recovered account signed out');
  verify((await a('/api/session')).status()===401,'Recovered account session denied after logout');
 }finally{
  await Promise.allSettled(contexts.map(c=>c.dispose()));
  if(fixturesStarted)try{await cleanup(admin,accounts);}catch{
   console.error('Cleanup needs attention: inspect only these synthetic accounts: '+accounts.map(account=>account.email).join(' and ')+'. No unrelated data will be deleted.');
   throw Error('CHECK: Staging fixture cleanup could not be confirmed.');
  }
 }
}
async function main(){
 const target=verifiedTarget(process.argv.slice(2));
 if(!process.stdin.isTTY)throw Error('CHECK: Run in your local CMD. A human security challenge is required.');
 const env=selectSecrets(parseEnv(readFileSync(resolve(root,'.dev.vars'),'utf8')),target);
 const admin=createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,options);
 await verifyAccess(target.origin);
 await assertEmptyProject(admin);
 console.log('PASS Dedicated staging database is empty and Access protected');
 const token=acquireAccessToken(target.origin);
 await checkConfig(target,token);
 if(!target.verifyOnly)runChild('release-staging.mjs',['--confirm-staging-release',target.origin,target.ref,target.account]);
 else console.log('Skipping upload; verifying the existing deployed version against your local staging build.');
 await verifyAccess(target.origin);
 await checkConfig(target,token);
 await checkBuild(target,token);
 const anonymousExport=await fetch(target.origin+'/api/account/export',{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});
 verify(isAccessChallenge(anonymousExport),'Anonymous export is also protected by Cloudflare Access');
 await privacySmoke(target,token,admin);
 // The real human CAPTCHA flow remains separate from the synthetic signup
 // links, and is executed only in the operator's regular browser.
 runChild('turnstile-staging.mjs',['--confirm-turnstile-staging',target.origin,target.ref]);
 await assertEmptyProject(admin);await verifyAccess(target.origin);
 console.log('PASS Verified staging release and human CAPTCHA checks; staging returned to empty. No real emails or production changes.');
 console.log('After the scheduled job has had 15 minutes to run, check its heartbeat with npm run ops:staging.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch(e){console.error(e?.message===usage||e?.message?.startsWith('CHECK:')?e.message:'Verified staging release stopped. Check the last PASS line, local staging configuration and network. No credentials printed.');process.exitCode=1;}
}
