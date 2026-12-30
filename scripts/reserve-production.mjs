// Creates only an empty Worker record and two paused, unbound queues.
// No deploy, code upload, DNS, route, secret, cron, queue message or plan changes.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertProductionConfig} from './production-gate.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const accountPattern=/^[a-f0-9]{32}$/;
const workerName='payfence';
const queueNames=['payfence-renewals-dead','payfence-renewals'];
const stagingQueueNames=['payfence-staging-renewals-dead','payfence-staging-renewals'];
const tag='payfence-private-reservation-v1';
const validId=v=>typeof v==='string'&&accountPattern.test(v);
const demand=(ok,message)=>{if(!ok)throw Error(message);};

export function reservationArgs(args){
 const [mode,account]=args;
 demand(args.length===2&&['--check','--confirm-private-production-reservation','--resume-private-production-reservation'].includes(mode)&&validId(account),'Usage: npm run reserve:production -- --check CLOUDFLARE_ACCOUNT_ID (read-only), or --confirm-private-production-reservation CLOUDFLARE_ACCOUNT_ID, or --resume-private-production-reservation CLOUDFLARE_ACCOUNT_ID');
 return {account,create:mode!=='--check',...(mode==='--resume-private-production-reservation'?{resume:true}:{})};
}

export function parseCredential(output){
 let c;
 try{c=JSON.parse(output);}catch{throw Error('Wrangler authentication output was not valid JSON. Sign in using wrangler login.');}
 demand(['api_token','oauth'].includes(c?.type)&&typeof c.token==='string'&&c.token.length>=20&&c.token.length<=4096&&/^[A-Za-z0-9._~+\/-]+={0,2}$/.test(c.token),'Expected Wrangler OAuth or an API token. Global API keys are not supported.');
 return c.token;
}
function localToken(){
 // Isolate Wrangler from application dotenv and build configuration. Never print
 // the subprocess output or credential; only use the token in memory for HTTPS.
 const dir=mkdtempSync(join(tmpdir(),'payfence-cf-auth-'));
 try{
  const r=spawnSync(process.execPath,[resolve(root,'node_modules/wrangler/bin/wrangler.js'),'auth','token','--json'],{
   cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:45000,maxBuffer:65536,
   env:{...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_HIDE_BANNER:'true',NO_COLOR:'1'}
  });
  demand(!r.error&&r.status===0,'Cloudflare authentication unavailable. Run npx wrangler login or check connectivity; no token printed.');
  return parseCredential(r.stdout);
 }finally{rmSync(dir,{recursive:true,force:true});}
}
// Do not log provider messages, URLs, request headers or any error stack.
// Classify only known network error codes, including Node's nested causes.
const transientCodes=new Set([
 'ENOTFOUND','EAI_AGAIN','ETIMEDOUT','ECONNRESET','ECONNREFUSED','ECONNABORTED',
 'EHOSTUNREACH','ENETUNREACH','EPIPE','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET',
 'UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','ERR_SOCKET_CONNECTION_TIMEOUT',
 'ABORT_ERR','TimeoutError','AbortError'
]);
function networkCode(error,depth=0){
 if(!error||depth>4)return null;
 if(transientCodes.has(error.code))return error.code;
 if(transientCodes.has(error.name))return error.name;
 const cause=networkCode(error.cause,depth+1);
 if(cause)return cause;
 if(Array.isArray(error.errors))for(const nested of error.errors.slice(0,8)){
  const code=networkCode(nested,depth+1);if(code)return code;
 }
 return null;
}
function requestLabel(path,method){
 if(path==='')return 'account identity';
 if(path==='/workers/workers'&&method==='POST')return 'create Worker';
 if(path==='/queues'&&method==='POST')return 'create queue';
 if(path.startsWith('/workers/workers/'))return 'verify reserved Worker';
 if(path.startsWith('/queues/'))return 'verify reserved queue';
 return path.startsWith('/workers/workers?')?'Worker inventory':'queue inventory';
}
export function makeApi(account,token,request=fetch,{delay=ms=>new Promise(r=>setTimeout(r,ms)),log=console.log}={}){
 demand(validId(account),'Invalid Cloudflare account.');
 const base='https://api.cloudflare.com/client/v4/accounts/'+account;
 return async (path,body)=>{
  // Only the documented account-scoped resource endpoints are reachable.
  demand(/^\/(?:workers\/workers(?:\/[a-f0-9]{32})?|queues(?:\/[a-f0-9]{32})?)(?:\?page=\d+&per_page=100)?$/.test(path)||path==='','Unexpected Cloudflare API path.');
  demand(body===undefined||path==='/workers/workers'||path==='/queues','Unexpected Cloudflare write.');
  const method=body===undefined?'GET':'POST';
  const read=method==='GET', label=requestLabel(path,method), attempts=read?3:1;
  const stop=reason=>Error('Cloudflare '+method+' '+label+' failed ('+reason+'). '+(read?'Read stopped; no automatic write retry. If creation already started, inspect with --check.':'Creation outcome may be unknown. Do not retry; inspect the dashboard and run --check.'));
  async function retry(reason,attempt){
   if(!read||attempt===attempts)return false;
   const wait=attempt*1000;
   log('RETRY Cloudflare '+label+' ('+reason+'); read attempt '+(attempt+1)+'/'+attempts+' in '+(wait/1000)+'s.');
   await delay(wait);return true;
  }
  for(let attempt=1;attempt<=attempts;attempt++){
   let response;
   try{response=await request(base+path,{
     method,
     headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body!==undefined?{'Content-Type':'application/json'}:{})},
     ...(body!==undefined?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(30000)
   });}catch(error){
    const code=networkCode(error);
    if(code&&await retry(code,attempt))continue;
    throw stop(code||'network error without a recognized code');
   }
   // Only retry temporary gateway/service failures on GET; never authorization,
   // rate limits, redirects, bad input, or a POST of any kind.
   if([502,503,504].includes(response.status)&&read){
    if(await retry('HTTP '+response.status,attempt))continue;
    throw stop('HTTP '+response.status);
   }
   let envelope;
   try{envelope=await response.json();}catch(error){
    const code=networkCode(error);
    if(code&&await retry(code,attempt))continue;
    throw stop(code||'unreadable response');
   }
   if(!response.ok||envelope?.success!==true||!Object.hasOwn(envelope,'result')||(envelope.errors&&(!Array.isArray(envelope.errors)||envelope.errors.length))){
    const codes=Array.isArray(envelope?.errors)?envelope.errors.map(e=>e?.code).filter(Number.isSafeInteger).slice(0,8).join(','):'';
    throw stop('HTTP '+response.status+(codes?' codes '+codes:''));
   }
   return envelope;
  }
  throw stop('attempts exhausted');
 };
}
export async function completeList(api,path){
 const all=[],seen=new Set();
 let total;
 for(let page=1;page<=100;page++){
  const {result, result_info:i}=await api(path+'?page='+page+'&per_page=100');
  demand(Array.isArray(result)&&i&&i.page===page&&i.per_page===100&&Number.isSafeInteger(i.total_count)&&i.total_count>=0&&result.length<=100,'Unverifiable Cloudflare pagination. Stopped.');
  if(total===undefined)total=i.total_count;
  demand(total===i.total_count,'Cloudflare inventory changed during listing. Stopped.');
  for(const x of result){
   const id=path==='/queues'?queueId(x):x?.id;
   const name=path==='/queues'?x?.queue_name:x?.name;
   demand(validId(id)&&typeof name==='string'&&!seen.has(id),'Unexpected or duplicate resource identity. Stopped.');
   seen.add(id);all.push(x);
  }
  demand(all.length<=total,'Cloudflare inventory count mismatch.');
  if(all.length===total)return all;
  demand(result.length===100,'Cloudflare returned an incomplete page. Stopped.');
 }
 throw Error('Cloudflare inventory exceeded safe inspection limit.');
}
export function assertDormantWorker(w,id){
 demand(w?.name===workerName&&validId(w.id)&&(!id||w.id===id)&&w.deployed_on===null&&
  w.subdomain?.enabled===false&&w.subdomain?.previews_enabled===false&&
  Array.isArray(w.tags)&&w.tags.includes(tag)&&
  (!w.references||Object.values(w.references).every(v=>Array.isArray(v)&&v.length===0))&&
  !w.logpush&&(!w.tail_consumers||Array.isArray(w.tail_consumers)&&w.tail_consumers.length===0),
  'Production Worker is not a verified unused private reservation. Stop and inspect it.');
}
// The list/create API uses queue_id; the single-resource GET may use id.
// Refuse conflicting identifiers and never use names as a direct endpoint ID.
function queueId(q){
 const value=q?.queue_id??q?.id;
 return validId(value)&&(q.queue_id===undefined||q.queue_id===value)&&(q.id===undefined||q.id===value)?value:null;
}
const countLabel=n=>Number.isSafeInteger(n)&&n>=0?String(n):'unknown';
function queueState(q){
 const paused=q?.settings?.delivery_paused;
 return 'paused='+(typeof paused==='boolean'?String(paused):'unknown')+', producers='+countLabel(q?.producers_total_count)+', consumers='+countLabel(q?.consumers_total_count);
}
export function assertPausedQueue(q,name,id){
 demand(q?.queue_name===name&&queueId(q)&&(!id||queueId(q)===id)&&q.settings?.delivery_paused===true&&
  q.producers_total_count===0&&q.consumers_total_count===0&&
  (q.producers===undefined||Array.isArray(q.producers)&&q.producers.length===0)&&
  (q.consumers===undefined||Array.isArray(q.consumers)&&q.consumers.length===0),
  'Queue '+name+' is not a verified paused, unbound reservation ('+queueState(q)+'). Stop and inspect; no existing resources were modified.');
}
async function verifyQueue(api,q,name,log){
 const id=queueId(q);
 demand(id&&q.queue_name===name,'Queue identity could not be verified for '+name+'. Stop and inspect.');
 const {result:details}=await api('/queues/'+id);
 assertPausedQueue(details,name,id);
 log('PASS Queue '+name+' ('+queueState(details)+')');
 return id;
}
const one=(items,key,name)=>{const hits=items.filter(x=>x[key]===name);demand(hits.length<=1,'Duplicate named resource. Stopped.');return hits[0];};

async function inventory(api,account){
 const {result:owner}=await api('');
 demand(owner?.id===account,'Cloudflare account identity could not be verified.');
 const workers=await completeList(api,'/workers/workers');
 const queues=await completeList(api,'/queues');
 const stage=one(workers,'name','payfence-staging');
 const stageQueues=stagingQueueNames.map(name=>one(queues,'queue_name',name));
 demand(stage&&stageQueues.every(Boolean),'Expected staging Worker and both staging queues not found; refusing another account.');
 return {workers,queues,stageIds:[stage.id,...stageQueues.map(queueId)],worker:one(workers,'name',workerName),productionQueues:queueNames.map(name=>one(queues,'queue_name',name))};
}

export async function reserveProduction(api,target,log=console.log){
 log('CHECK Read-only account and resource inventory; no creation requests have started.');
 const before=await inventory(api,target.account);
 log('PASS Specified Cloudflare account and existing staging resource identities verified');
 const present=Number(!!before.worker)+before.productionQueues.filter(Boolean).length;
 if(!target.create&&present===0){log('PASS All three production names are available; no resources created.');return 'available';}
 if(target.create&&!target.resume)demand(present===0,'Production name already exists. No resources created or modified. Use --check, then inspect the dashboard.');
 if(!target.create||target.resume){
  log('CHECK Worker '+workerName+': '+(before.worker?'present':'missing'));
  before.productionQueues.forEach((q,i)=>log('CHECK Queue '+queueNames[i]+': '+(q?'present ('+queueState(q)+')':'missing')));
  demand(before.worker,'Partial production reservation detected without the tagged private Worker. Stop and inspect; no writes performed.');
  const {result:details}=await api('/workers/workers/'+before.worker.id);
  assertDormantWorker(details,before.worker.id);
  log('PASS Existing tagged, undeployed Worker verified; public URLs disabled');
 }
 const created=[];
 for(let i=0;i<queueNames.length;i++){
  const q=before.productionQueues[i];
  if(q)created[i]=await verifyQueue(api,q,queueNames[i],log);
 }
 if(present===3){
  log('PASS Private undeployed Worker and two paused, unbound queues verified. No resources changed.');
  return 'reserved';
 }
 if(!target.create)throw Error('Partial production reservation detected. Existing resources verified safe. Run --resume-private-production-reservation to create only missing queues. No resources changed.');
 // Never request an overage or upgrade; count only missing queue records.
 demand(before.queues.length+queueNames.length-before.productionQueues.filter(Boolean).length<=10000,'Not enough room within the included queue count. No resources created.');
 let workerId=before.worker?.id;
 if(!target.resume){
  log('START Creation of empty production Worker; writes will never be retried automatically.');
  const {result:w}=await api('/workers/workers',{
   name:workerName,subdomain:{enabled:false,previews_enabled:false},tags:[tag],
   logpush:false,observability:{enabled:true,redact_query_string:true,logs:{enabled:true,invocation_logs:false,head_sampling_rate:1},traces:{enabled:false}}
  });
  demand(validId(w?.id)&&w.name===workerName,'Worker creation response ambiguous. Stop and inspect the dashboard.');
  workerId=w.id;
  const {result:verifiedWorker}=await api('/workers/workers/'+workerId);
  assertDormantWorker(verifiedWorker,workerId);
  log('PASS New un-deployed production Worker; workers.dev and preview URLs disabled');
 }else log('START Resume: only missing queues will be created. Existing resources will not be modified.');
 for(let i=0;i<queueNames.length;i++){
  const name=queueNames[i];
  if(created[i])continue;
  const {result:q}=await api('/queues',{queue_name:name,settings:{delivery_paused:true}});
  // POST response fields are optional. Read the new queue independently;
  // if the response omits its ID, discover the previously absent name.
  demand(!q?.queue_name||q.queue_name===name,'Queue creation response name mismatch. Stop and inspect.');
  const responseId=queueId(q);
  demand(!(q?.queue_id!==undefined||q?.id!==undefined)||responseId,'Queue creation response identity ambiguous. Stop and inspect.');
  const identity=responseId?{queue_id:responseId,queue_name:name}:one(await completeList(api,'/queues'),'queue_name',name);
  demand(identity,'Queue creation not confirmed by inventory. Stop and inspect with --check.');
  created[i]=await verifyQueue(api,identity,name,log);
  log('PASS Created paused, unbound queue: '+name);
 }
 const after=await inventory(api,target.account);
 demand(JSON.stringify(after.stageIds)===JSON.stringify(before.stageIds),'Staging resource identities changed; inspect dashboard.');
 assertDormantWorker(after.worker,workerId);
 for(let i=0;i<queueNames.length;i++){
  demand(queueId(after.productionQueues[i])===created[i],'Queue reservation identity changed. Stop and inspect.');
  await verifyQueue(api,after.productionQueues[i],queueNames[i],log);
 }
 log('PASS All production reservations reverified; staging resource identities unchanged.');
 log('No deployment, routes, credentials, queue messages, consumers, cron triggers or billing changes requested. Public launch remains locked.');
 return 'reserved';
}
async function main(){
 const target=reservationArgs(process.argv.slice(2));
 assertProductionConfig(JSON.parse(readFileSync(resolve(root,'wrangler.jsonc'),'utf8')));
 if(process.env.CLOUDFLARE_ACCOUNT_ID)demand(process.env.CLOUDFLARE_ACCOUNT_ID===target.account,'Cloudflare environment account conflicts with the confirmed target.');
 await reserveProduction(makeApi(target.account,localToken()),target);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch(e){console.error(e?.message||'Production reservation stopped.');process.exitCode=1;}
}
