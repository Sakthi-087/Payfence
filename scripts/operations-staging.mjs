// Read-only operator check. No account creation, email, queue, secrets upload,
// public endpoint, or production target. Never print provider responses.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import {createClient} from '@supabase/supabase-js';
import {selectSecrets,verifyAccess,isAccessChallenge} from './configure-staging.mjs';
import {hostedTarget,acquireAccessToken} from './hosted-smoke.mjs';
import {protectedRequest} from './turnstile-staging.mjs';

const usage='Usage: npm run ops:staging -- --confirm-staging-ops STAGING_WORKER_ORIGIN STAGING_PROJECT_REF [--expect-paused]';
export function operationsTarget(args){
 const [opt,origin,ref,mode,...rest]=args;
 if(opt!=='--confirm-staging-ops'||rest.length||(mode!==undefined&&mode!=='--expect-paused'))throw Error(usage);
 try{return {...hostedTarget(['--confirm-hosted-staging',origin,ref]),expected:mode==='--expect-paused'?'paused':'disabled'};}
 catch{throw Error(usage);}
}

const counters=['pending','overdue_pending','sending','stale_sending','failed','uncertain','accepted_last_24h'];
const natural=n=>Number.isSafeInteger(n)&&n>=0;
export function assessOperations(rows,expected){
 if(!['success','disabled','paused'].includes(expected)||!Array.isArray(rows)||rows.length!==1)throw Error('Invalid operations snapshot.');
 const s=rows[0];
 if(!s||!['success','disabled','paused','failed',null].includes(s.scheduler_state)||!counters.every(k=>natural(s[k]))||
   s.overdue_pending>s.pending||s.stale_sending>s.sending||
   (s.scheduler_state===null?s.scheduler_age_seconds!==null:!natural(s.scheduler_age_seconds))||
   (s.scheduler_state==='success'?(!natural(s.scheduler_published)||s.scheduler_published>500):s.scheduler_published!==null))throw Error('Invalid operations snapshot.');
 const hasBudget=Object.hasOwn(s,'budget_limit')||Object.hasOwn(s,'budget_reserved');
 if(hasBudget&&(s.budget_limit!==100||!natural(s.budget_reserved)||s.budget_reserved>s.budget_limit))throw Error('Invalid delivery budget snapshot.');
 const snapshot={scheduler_state:s.scheduler_state,scheduler_age_seconds:s.scheduler_age_seconds,scheduler_published:s.scheduler_published};
 for(const k of counters)snapshot[k]=s[k];
 if(hasBudget){snapshot.budget_limit=s.budget_limit;snapshot.budget_reserved=s.budget_reserved;}
 const issues=[];
 if(hasBudget&&s.budget_reserved>=s.budget_limit)issues.push('Daily renewal delivery budget exhausted; eligible reminders may be deferred. Review demand and provider quota.');
 else if(hasBudget&&s.budget_reserved>=80)issues.push('Daily renewal delivery budget is at least 80% reserved. Review demand and provider quota.');
 if(snapshot.scheduler_state===null)issues.push('No hosted scheduler heartbeat recorded.');
 else{
  if(snapshot.scheduler_age_seconds>2700)issues.push('Scheduler heartbeat older than 45 minutes.');
  if(snapshot.scheduler_state!==expected)issues.push('Scheduler state differs from the explicitly expected state.');
 }
 if(snapshot.overdue_pending>0)issues.push('Pending reminders older than 30 minutes.');
 if(snapshot.stale_sending>0)issues.push('Sending reminders older than 20 minutes.');
 if(snapshot.failed>0||snapshot.uncertain>0)issues.push('Failed or uncertain provider outcomes require review; never blindly resend.');
 return {snapshot,issues,ok:issues.length===0};
}

// Enforce the exact read-only RPC endpoint, even if the SDK changes its behavior.
export function snapshotFetch(origin,fetcher=fetch){
 return async(input,init)=>{
  const u=new URL(input instanceof Request?input.url:String(input));
  const method=init?.method??(input instanceof Request?input.method:'GET');
  if(u.origin!==origin||u.pathname!=='/rest/v1/rpc/renewal_operations_snapshot'||u.search||u.hash||method!=='GET')throw Error('Blocked unexpected operations request.');
  try{return await fetcher(input,{...init,redirect:'error',signal:AbortSignal.timeout(15000)});}
  catch{throw Error('Operations snapshot unavailable.');}
 };
}
export async function readOperationsSnapshot(env){
 const admin=createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{fetch:snapshotFetch(env.SUPABASE_URL)}
 });
 const {data,error}=await admin.rpc('renewal_operations_snapshot',{}, {get:true});
 if(error)throw Error('Private database snapshot unavailable. Check migration and staging credentials.');
 return data;
}
export async function verifyOperationsEdge(target,token,fetcher=fetch){
 await verifyAccess(target.origin,fetcher);
 const anon=await fetcher(target.origin+'/api/health',{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});
 if(!isAccessChallenge(anon))throw Error('Staging health endpoint is not protected by Access.');
 const health=await protectedRequest(target.origin,token,'health','GET',undefined,fetcher);
 const body=await health.json().catch(()=>null);
 if(health.status!==200||health.headers.get('cache-control')!=='no-store'||!body||Object.keys(body).length!==1||body.status!=='ok')throw Error('Protected edge liveness check failed.');
 const config=await protectedRequest(target.origin,token,'config','GET',undefined,fetcher);
 const cfg=await config.json().catch(()=>null);
 if(config.status!==200||cfg?.configured!==true||cfg?.emailRemindersConfigured!==false)throw Error('Expected connected staging with hosted email delivery disabled.');
}
async function main(){
 const target=operationsTarget(process.argv.slice(2));
 const env=selectSecrets(parseEnv(readFileSync(new URL('../.dev.vars',import.meta.url),'utf8')),target);
 // Do not request a token until the exact staging Access challenge is verified.
 await verifyAccess(target.origin);
 await verifyOperationsEdge(target,acquireAccessToken(target.origin));
 console.log('PASS Protected staging health and configuration; email delivery disabled');
 const result=assessOperations(await readOperationsSnapshot(env),target.expected);
 console.log(JSON.stringify(result.snapshot,null,2));
 if(!Object.hasOwn(result.snapshot,'budget_limit'))console.log('NOTE Delivery budget metrics are not installed on this staging schema yet.');
 for(const issue of result.issues)console.error('CHECK: '+issue);
 if(!result.ok){process.exitCode=1;return;}
 console.log('PASS Private operations snapshot meets the expected staging state.');
 console.log('Queue/DLQ and provider delivery metrics still require separate Cloudflare/Brevo checks.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch(error){
  // Error bodies, credentials and Access redirect URLs are never printed.
  console.error(error?.message===usage?usage:'Operations check incomplete. Verify staging protection, browser authentication, migration and local credentials. No credentials printed.');
  process.exitCode=2;
 }
}
