// Local Worker cron/queue integration test with a real dedicated staging database.
// Default: strictly simulated Brevo. Optional: real Brevo sandbox, NEVER delivery.
// No deployed Worker changes, no Cloudflare queue publication or real SMTP.
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import {createClient} from '@supabase/supabase-js';
import {selectSecrets,verifyAccess} from './configure-staging.mjs';
import {hostedTarget,assertEmptyProject,acquireAccessToken} from './hosted-smoke.mjs';
import {protectedRequest,validateTurnstileConfig} from './turnstile-staging.mjs';

const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const endpoint='https://api.brevo.com/v3/smtp/email';
const synthetic=/^payfence-renewal-[0-9a-f]{32}@example\.com$/;
const verify=(ok,label)=>{if(!ok)throw Error('CHECK: '+label);console.log('PASS '+label);};

export function renewalTarget(args){
 const [opt,origin,ref,mode,...rest]=args;
 if(opt!=='--confirm-renewal-staging'||rest.length||mode!==undefined&&mode!=='--brevo-sandbox')throw Error('Usage: npm run test:renewals-staging -- --confirm-renewal-staging STAGING_WORKER_ORIGIN STAGING_PROJECT_REF [--brevo-sandbox]');
 return {...hostedTarget(['--confirm-hosted-staging',origin,ref]),realBrevo:mode==='--brevo-sandbox'};
}
export function renewalEnv(local,target){
 const selected=selectSecrets(local,target);
 const apiKey=target.realBrevo?local.BREVO_API_KEY:'synthetic-brevo-key';
 const sender=target.realBrevo?local.BREVO_SENDER_EMAIL:'sender@example.com';
 if(typeof apiKey!=='string'||apiKey.length<16||/\s/.test(apiKey)||typeof sender!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender))throw Error('CHECK: Add the Brevo sandbox API key and verified sender to your ignored local .dev.vars. No fixtures created.');
 return {...selected,APP_ORIGIN:'https://payfence-renewal-smoke.test',BREVO_API_KEY:apiKey,BREVO_SENDER_EMAIL:sender,BREVO_SANDBOX:'YES'};
}
// Independent guard around every Brevo request, including the simulated path.
// Refuse arbitrary recipients, missing drop headers, extra recipients, redirect,
// unrecognized fields or real user information. Never print bodies or API keys.
export function safeSandboxRequest(input,init,expectedEmail,env){
 const url=input instanceof Request?input.url:String(input);
 if(url!==endpoint||init?.method!=='POST'||init.redirect!=='error'||!synthetic.test(expectedEmail))throw Error('Blocked unsafe Brevo request.');
 let body;
 try{body=JSON.parse(init.body);}catch{throw Error('Blocked unsafe Brevo request.');}
 const h=new Headers(init.headers);
 const allowedKeys=['sender','to','headers','subject','textContent'];
 if(!body||Object.keys(body).length!==allowedKeys.length||Object.keys(body).some(k=>!allowedKeys.includes(k))||
  !Array.isArray(body.to)||body.to.length!==1||Object.keys(body.to[0]||{}).length!==1||body.to[0]?.email!==expectedEmail||
  body.headers?.['X-Sib-Sandbox']!=='drop'||Object.keys(body.headers||{}).length!==1||
  body.sender?.email!==env.BREVO_SENDER_EMAIL||body.sender?.name!=='PayFence'||Object.keys(body.sender||{}).length!==2||
  h.get('api-key')!==env.BREVO_API_KEY||body.subject!=='Upcoming subscription renewal'||typeof body.textContent!=='string'||!body.textContent.includes('PayFence does not block charges.'))throw Error('Blocked unsafe Brevo request.');
 return body;
}
function dateAfter(days){return new Date(Date.now()+days*86400000).toISOString().slice(0,10);}
async function cleanup(admin,id,email){
 if(!id){
  const users=await admin.auth.admin.listUsers({page:1,perPage:100});
  if(users.error)throw Error();
  id=users.data.users.find(user=>user.email===email)?.id;
 }
 if(id){
  const user=await admin.auth.admin.getUserById(id);
  if(user.data?.user?.email===email&&synthetic.test(email)){
   const deleted=await admin.auth.admin.deleteUser(id);
   if(deleted.error)throw Error();
  }else if(user.error?.status!==404&&user.error?.code!=='user_not_found')throw Error();
 }
 await assertEmptyProject(admin);
 console.log('PASS Disposable renewal test data removed; staging returned to empty');
}
async function main(){
 const target=renewalTarget(process.argv.slice(2));
 const local=parseEnv(readFileSync(new URL('../.dev.vars',import.meta.url),'utf8'));
 const env=renewalEnv(local,target);
 const admin=createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,opts);
 await verifyAccess(target.origin);
 await assertEmptyProject(admin);
 console.log('PASS Dedicated staging is empty and Cloudflare Access protected');
 const token=acquireAccessToken(target.origin);
 const cfg=await protectedRequest(target.origin,token,'config');
 verify(cfg.status===200,'Protected staging API reachable');
 validateTurnstileConfig(await cfg.json());
 console.log('PASS Hosted reminder delivery remains disabled');
 const {default:worker}=await import('../dist/staging/payfence_staging/index.js');
 const marker=randomUUID().replaceAll('-','');
 const email='payfence-renewal-'+marker+'@example.com';
 const password='Pf!'+randomBytes(24).toString('base64url');
 const queue=[],providerCalls=[];
 env.RENEWALS={sendBatch:async batch=>{queue.push(...batch.map(m=>m.body));}};
 const originalFetch=globalThis.fetch;
 let id,attempted=false,phase='creating fixture';
 const dbCheck=async(table)=>{const r=await admin.from(table).select('*').eq('user_id',id);if(r.error)throw Error();return r.data;};
 const scheduled=async()=>{let job;worker.scheduled({},env,{waitUntil(p){job=p;}});await job;};
 const consume=async(ids)=>{
  let acks=0,retries=0;
  await worker.queue({messages:ids.map(id=>({body:{id},ack(){acks++;},retry(){retries++;}}))},env);
  verify(acks===ids.length&&retries===0,'Queue acknowledges completed processing attempts');
 };
 try{
  await assertEmptyProject(admin);attempted=true;
  const created=await admin.auth.admin.createUser({email,password,email_confirm:true});
  id=created.data?.user?.id;
  verify(!created.error&&!!id,'Created confirmed disposable renewal account without email');
  console.log('Disposable account: '+email);
  const testName=label=>'Renewal test '+marker.slice(0,8)+' '+label;
  const labels=['accepted','paused-before-claim','optout-before-claim','already-paused','far-future',...(!target.realBrevo?['known-failure','uncertain']:[])];
  const inserted=await admin.from('subscriptions').insert(labels.map(label=>({user_id:id,name:testName(label),amount:1,currency:'INR',cycle:'monthly',category:'Other',next_date:dateAfter(label==='far-future'?30:1),status:label==='already-paused'?'paused':'active'}))).select('id,name');
  verify(!inserted.error&&inserted.data?.length===labels.length,'Created only fictional subscriptions');
  const byName=Object.fromEntries(labels.map(label=>[label,inserted.data.find(row=>row.name===testName(label)).id]));
  const pref=await admin.from('preferences').insert({user_id:id,email_reminders:true,lead_days:3});
  verify(!pref.error,'Enabled reminder consent for the disposable account only');
  // This interceptor cannot send ordinary email, even if Worker sandbox logic regresses.
  globalThis.fetch=async(input,init)=>{
   const url=input instanceof Request?input.url:String(input);
   if(url.startsWith(env.SUPABASE_URL+'/'))return originalFetch(input,init);
   const payload=safeSandboxRequest(input,init,email,env);
   const label=labels.find(label=>payload.textContent.includes(testName(label)+' (INR 1)'));
   if(!label||!['accepted','known-failure','uncertain'].includes(label)||target.realBrevo&&label!=='accepted')throw Error('Blocked unexpected reminder.');
   providerCalls.push(label);
   if(target.realBrevo)return originalFetch(input,{...init,redirect:'error',signal:AbortSignal.timeout(20000)});
   const status=label==='known-failure'?400:label==='uncertain'?503:201;
   return new Response(JSON.stringify(status===201?{messageId:'synthetic-sandbox-acceptance'}:{message:'Synthetic provider response'}),{status,headers:{'Content-Type':'application/json'}});
  };
  phase='scheduling and deduplication';
  await scheduled();
  let rows=await dbCheck('reminder_outbox');
  const expected=labels.filter(label=>!['already-paused','far-future'].includes(label));
  verify(rows.length===expected.length&&rows.every(row=>row.state==='pending'&&row.attempts===0)&&expected.every(label=>rows.some(row=>row.subscription_id===byName[label])),'Cron enqueues only due active opted-in renewals');
  const jobs=Object.fromEntries(expected.map(label=>[label,rows.find(row=>row.subscription_id===byName[label]).id]));
  verify(queue.length===expected.length&&queue.every(job=>Object.values(jobs).includes(job.id)),'Local queue contains only expected synthetic jobs');
  const firstIds=queue.map(job=>job.id).sort().join(',');
  queue.length=0;await scheduled();
  rows=await dbCheck('reminder_outbox');
  verify(rows.length===expected.length&&queue.map(job=>job.id).sort().join(',')===firstIds,'Repeated Cron enqueue is idempotent');
  phase='pause and safe recovery';
  env.RENEWAL_DELIVERY_PAUSED='YES';
  queue.length=0;await scheduled();
  verify(queue.length===0,'Explicit pause prevents new renewal publications');
  const providerCount=providerCalls.length;
  await consume([jobs.accepted]);
  rows=await dbCheck('reminder_outbox');
  verify(rows.find(row=>row.id===jobs.accepted)?.state==='pending'&&providerCalls.length===providerCount,'Paused consumer leaves the durable job pending without provider calls');
  delete env.RENEWAL_DELIVERY_PAUSED;
  await scheduled();
  verify(queue.map(job=>job.id).sort().join(',')===firstIds,'Resumed scheduler safely republishes pending notifications');
  phase='consumer and revalidation';
  const paused=await admin.from('subscriptions').update({status:'paused'}).eq('id',byName['paused-before-claim']).eq('user_id',id);
  verify(!paused.error,'Paused a fixture after enqueue');
  await consume([jobs.accepted,jobs.accepted,jobs['paused-before-claim'],...(!target.realBrevo?[jobs['known-failure'],jobs.uncertain,jobs.uncertain]:[])]);
  rows=await dbCheck('reminder_outbox');
  const state=label=>rows.find(row=>row.id===jobs[label]);
  verify(state('accepted')?.state==='sent'&&state('accepted').attempts===1&&!!state('accepted').provider_id,'One accepted sandbox request recorded; duplicate delivery ignored');
  verify(state('paused-before-claim')?.state==='cancelled'&&state('paused-before-claim').attempts===0,'Subscription pause cancels a queued reminder');
  if(!target.realBrevo){
   verify(state('known-failure')?.state==='failed'&&state('known-failure').attempts===1,'Known provider failure recorded without resend');
   verify(state('uncertain')?.state==='uncertain'&&state('uncertain').attempts===1,'Ambiguous provider response is not automatically resent');
  }
  const revoked=await admin.from('preferences').update({email_reminders:false}).eq('user_id',id);
  verify(!revoked.error,'Revoked fixture reminder consent after enqueue');
  await consume([jobs['optout-before-claim']]);
  rows=await dbCheck('reminder_outbox');
  verify(state('optout-before-claim')?.state==='cancelled'&&state('optout-before-claim').attempts===0,'Opt-out cancels a queued reminder');
  queue.length=0;await scheduled();
  verify(queue.length===0,'No terminal or opted-out reminder is re-enqueued');
  verify(providerCalls.length===(target.realBrevo?1:3)&&new Set(providerCalls).size===providerCalls.length,'Exactly the intended unique sandbox provider calls occurred');
  console.log(target.realBrevo?'Renewal flow passed with REAL Brevo sandbox API acceptance. No email sent.':'Renewal flow passed with SIMULATED Brevo provider. No external email request made.');
 }catch(error){
  console.error(error?.message?.startsWith('CHECK:')?error.message:'Renewal verification stopped at '+phase+'. Provider details hidden.');
  process.exitCode=1;
 }finally{
  globalThis.fetch=originalFetch;
  if(attempted)try{await cleanup(admin,id,email);}catch{console.error('Cleanup needs attention: review only the disposable account '+email+' in the dedicated staging project.');process.exitCode=1;}
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch(error){console.error(/^(CHECK:|Usage:)/.test(error?.message||'')?error.message:'Renewal initialization failed. Check local staging configuration and Access. No credentials printed.');process.exitCode=1;}
}
