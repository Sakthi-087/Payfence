import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeApi,reservationArgs,parseCredential,completeList,reserveProduction,assertDormantWorker,assertPausedQueue} from './reserve-production.mjs';
const id=n=>n.toString(16).padStart(32,'0');
const account=id(1), target={account,create:true}, silent=()=>{};
const worker=(name='payfence',n=4)=>({id:id(n),name,deployed_on:null,subdomain:{enabled:false,previews_enabled:false},tags:['payfence-private-reservation-v1'],references:{domains:[],queues:[],workers:[]},logpush:false,tail_consumers:[]});
const queue=(queue_name,n)=>({queue_name,queue_id:id(n),settings:{delivery_paused:true},producers_total_count:0,consumers_total_count:0,producers:[],consumers:[]});
function fake({initialWorker=[],initialQueue=[],change,failAt,queueCreateResult,queueDetails}={}){
 let workers=[worker('payfence-staging',2),...initialWorker],queues=[queue('payfence-staging-renewals-dead',3),queue('payfence-staging-renewals',5),...initialQueue];
 const writes=[],reads=[];
 const api=async(path,body)=>{
  if(body!==undefined){
   writes.push({path,body:structuredClone(body)});
   if(writes.length===failAt)throw Error('Synthetic timeout');
   if(path==='/workers/workers'){
    assert.equal(body.name,'payfence');assert.deepEqual(body.subdomain,{enabled:false,previews_enabled:false});
    assert.deepEqual(body.tags,['payfence-private-reservation-v1']);
    assert.equal(body.observability.redact_query_string,true);
    assert.equal(body.observability.logs.invocation_logs,false);
    assert.equal(body.observability.traces.enabled,false);
    workers.push(worker());return {result:worker()};
   }
   assert.equal(path,'/queues');assert.deepEqual(body.settings,{delivery_paused:true});
   const q=queue(body.queue_name,10+writes.length);queues.push(q);return {result:queueCreateResult?queueCreateResult(structuredClone(q)):q};
  }
  reads.push(path);
  if(path==='')return {result:{id:account}};
  if(path==='/workers/workers/'+id(4))return {result:structuredClone(workers.find(w=>w.id===id(4)))};
  if(/^\/queues\/[a-f0-9]{32}$/.test(path)){
   const q=structuredClone(queues.find(q=>q.queue_id===path.split('/').at(-1)));
   return {result:queueDetails?queueDetails(q):q};
  }
  const all=path.startsWith('/workers/workers?')?workers:queues;
  const page=Number(new URLSearchParams(path.split('?')[1]).get('page'));
  const res={result:structuredClone(all.slice((page-1)*100,page*100)),result_info:{page,per_page:100,total_count:all.length}};
  return change?.(path,res,reads,writes)||res;
 };
 return {api,writes,reads};
}
test('explicit account and mode required; no default create or deployment mode',()=>{
 assert.deepEqual(reservationArgs(['--check',account]),{account,create:false});
 assert.deepEqual(reservationArgs(['--confirm-private-production-reservation',account]),target);
 assert.deepEqual(reservationArgs(['--resume-private-production-reservation',account]),{...target,resume:true});
 for(const args of [[],['--deploy',account],['--check','other'],['--check',account,'--yes']])assert.throws(()=>reservationArgs(args),/Usage/);
});
test('credential parser accepts scoped tokens and rejects global keys or malformed output without exposing contents',()=>{
 const token='synthetic-token-never-used';
 assert.equal(parseCredential(JSON.stringify({type:'oauth',token})),token);
 for(const v of ['secret malformed',{type:'api_key',key:token},{type:'oauth',token:'wrong\nvalue'}]){
  assert.throws(()=>parseCredential(typeof v==='string'?v:JSON.stringify(v)),e=>!e.message.includes(token)&&!e.message.includes('secret malformed'));
 }
});
test('API restricts destinations and methods, refuses redirects and hides provider-supplied secret strings',async()=>{
 const calls=[],token='synthetic-test-secret-12345';
 const api=makeApi(account,token,async(url,options)=>{
  calls.push({url,options});return {ok:false,status:403,json:async()=>({success:false,errors:[{code:10000,message:token}]})};
 });
 await assert.rejects(api('https://other.example'),/Unexpected/);
 await assert.rejects(api('',{name:'x'}),/Unexpected/);
 await assert.rejects(api('/queues/'+id(4),{settings:{delivery_paused:true}}),/Unexpected/);
 await assert.rejects(api('/queues'),e=>/HTTP 403 codes 10000/.test(e.message)&&!e.message.includes(token));
 assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.cloudflare.com/client/v4/accounts/'+account+'/queues');
 assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.method,'GET');
});
test('check-only mode never writes; creation uses only new records, paused and disabled',async()=>{
 const f=fake();
 assert.equal(await reserveProduction(f.api,{...target,create:false},silent),'available');
 assert.equal(f.writes.length,0);
 assert.equal(await reserveProduction(f.api,target,silent),'reserved');
 assert.deepEqual(f.writes.map(x=>[x.path,x.body.name||x.body.queue_name]),[['/workers/workers','payfence'],['/queues','payfence-renewals-dead'],['/queues','payfence-renewals']]);
 assert.equal(await reserveProduction(f.api,{...target,create:false},silent),'reserved');
 assert.equal(f.writes.length,3);
 await assert.rejects(reserveProduction(f.api,target,silent),/already exists/);assert.equal(f.writes.length,3);
});
test('each possible existing resource stops all creates',async()=>{
 for(const options of [{initialWorker:[worker()]},{initialQueue:[queue('payfence-renewals',6)]},{initialQueue:[queue('payfence-renewals-dead',7)]}]){
  const f=fake(options);await assert.rejects(reserveProduction(f.api,target,silent),/already exists/);assert.equal(f.writes.length,0);
 }
});
test('aborted or ambiguous inventory and wrong account do not create',async()=>{
 const f=fake({change:(path,res)=>path.startsWith('/queues?')?{result:res.result}:undefined});
 await assert.rejects(reserveProduction(f.api,target,silent),/pagination/);assert.equal(f.writes.length,0);
 const wrong=fake();await assert.rejects(reserveProduction(async(path,body)=>path===''?{result:{id:id(99)}}:wrong.api(path,body),target,silent),/account identity/);assert.equal(wrong.writes.length,0);
 const staging=fake({change:(path,res)=>path.startsWith('/workers/workers?')?{result:[],result_info:{page:1,per_page:100,total_count:0}}:undefined});
 await assert.rejects(reserveProduction(staging.api,target,silent),/staging Worker/);assert.equal(staging.writes.length,0);
});
test('full paginated inventory includes a collision beyond the first page',async()=>{
 const rows=Array.from({length:101},(_,i)=>worker(i===100?'payfence':'other-'+i,100+i));
 const pages=await completeList(async path=>{const page=Number(new URLSearchParams(path.split('?')[1]).get('page'));return {result:rows.slice((page-1)*100,page*100),result_info:{page,per_page:100,total_count:101}}},'/workers/workers');
 assert.equal(pages.length,101);assert.equal(pages.at(-1).name,'payfence');
});
test('partial creation stops immediately; rerun refuses and check reports partial',async()=>{
 const f=fake({failAt:2});
 await assert.rejects(reserveProduction(f.api,target,silent),/Synthetic timeout/);assert.equal(f.writes.length,2);
 await assert.rejects(reserveProduction(f.api,target,silent),/already exists/);
 await assert.rejects(reserveProduction(f.api,{...target,create:false},silent),/Partial/);
 assert.equal(f.writes.length,2);
});
test('unverified Worker and queue states fail closed',()=>{
 for(const change of [w=>w.deployed_on='2026-12-30',w=>w.subdomain.enabled=true,w=>w.subdomain.previews_enabled=true,w=>w.tags=[],w=>w.references.domains=[{}],w=>w.logpush=true]){
  const w=worker();change(w);assert.throws(()=>assertDormantWorker(w),/not a verified/);
 }
 for(const change of [q=>q.settings.delivery_paused=false,q=>q.producers_total_count=1,q=>q.consumers_total_count=1,q=>q.consumers=[{}]]){
  const q=queue('payfence-renewals',10);change(q);assert.throws(()=>assertPausedQueue(q,'payfence-renewals'),/not a verified/);
 }
});
test('post-create verification prevents queue creation if Worker routing is not locked',async()=>{
 const f=fake();
 const api=async(path,body)=>{const result=await f.api(path,body);if(path==='/workers/workers/'+id(4))result.result.subdomain.previews_enabled=true;return result;};
 await assert.rejects(reserveProduction(api,target,silent),/not a verified/);assert.equal(f.writes.length,1);
});

test('transient DNS and socket failures retry safe GET only, with sanitized progress',async()=>{
 const token='synthetic-private-token-12345', logs=[], waits=[];
 let calls=0;
 const api=makeApi(account,token,async(_url,options)=>{
  assert.equal(options.method,'GET');calls++;
  if(calls===1)throw Object.assign(new TypeError(token),{cause:{code:'EAI_AGAIN',message:token}});
  if(calls===2)throw Object.assign(new TypeError(token),{cause:{errors:[{code:'ECONNRESET',message:token}]}});
  return {ok:true,status:200,json:async()=>({success:true,result:{id:account}})};
 },{delay:async ms=>waits.push(ms),log:line=>logs.push(line)});
 assert.equal((await api('')).result.id,account);assert.equal(calls,3);
 assert.deepEqual(waits,[1000,2000]);
 assert.match(logs[0],/account identity.*EAI_AGAIN.*2\/3/);
 assert.match(logs[1],/ECONNRESET.*3\/3/);
 assert.ok(logs.every(l=>!l.includes(token)));
});
test('read retries bounded; creation requests are single-attempt even on timeout',async()=>{
 for(const [path,body,max] of [['/queues',undefined,3],['/queues',{queue_name:'payfence-renewals'},1]]){
  let n=0;const waits=[];
  const api=makeApi(account,'synthetic-secret',async()=>{n++;throw {cause:{code:'UND_ERR_CONNECT_TIMEOUT',message:'private secret'}};},{delay:async ms=>waits.push(ms),log:silent});
  await assert.rejects(api(path,body),e=>e.message.includes('UND_ERR_CONNECT_TIMEOUT')&&!e.message.includes('private secret')&&(max!==1||e.message.includes('Do not retry')));
  assert.equal(n,max);assert.equal(waits.length,max-1);
 }
});
test('GET temporary HTTP 503 retries but 429, 403, invalid JSON and unknown failures stop',async()=>{
 for(const [status,expected] of [[503,3],[429,1],[403,1]]){
  let n=0;
  const api=makeApi(account,'synthetic-secret',async()=>{n++;return {ok:false,status,json:async()=>({success:false,errors:[]})}},{delay:async()=>{},log:silent});
  await assert.rejects(api('/workers/workers?page=1&per_page=100'),new RegExp('HTTP '+status));assert.equal(n,expected);
 }
 let n=0;
 const bad=makeApi(account,'synthetic-secret',async()=>{n++;return {ok:true,status:200,json:async()=>{throw SyntaxError('private raw text')}}},{delay:async()=>{},log:silent});
 await assert.rejects(bad(''),e=>/unreadable response/.test(e.message)&&!e.message.includes('private raw text'));assert.equal(n,1);
 const unknown=makeApi(account,'synthetic-secret',async()=>{n++;throw Error('untrusted redirect or other failure')},{delay:async()=>{},log:silent});
 await assert.rejects(unknown(''),/network error without a recognized code/);assert.equal(n,2);
});
test('a POST gateway failure is never retried, even when response outcome ambiguous',async()=>{
 let n=0;
 const api=makeApi(account,'synthetic-secret',async()=>{n++;return {ok:false,status:503,json:async()=>({success:false,errors:[]})}},{delay:async()=>{throw Error('must not wait')},log:silent});
 await assert.rejects(api('/workers/workers',{name:'payfence'}),/POST create Worker.*HTTP 503.*Do not retry/);assert.equal(n,1);
});
test('read body stream failures retry only recognized transient conditions',async()=>{
 let n=0;
 const api=makeApi(account,'synthetic-secret',async()=>{
  n++;return {ok:true,status:200,json:async()=>{if(n===1)throw {cause:{code:'UND_ERR_SOCKET'}};return {success:true,result:[]}}};
 },{delay:async()=>{},log:silent});
 assert.deepEqual((await api('/queues')).result,[]);assert.equal(n,2);
});

const resume={...target,resume:true};
test('sparse queue creation responses are independently verified, including GET id alias',async()=>{
 for(const response of [q=>({queue_id:q.queue_id}),q=>({}),q=>({id:q.queue_id})]){
  const f=fake({queueCreateResult:response,queueDetails:q=>{q.id=q.queue_id;delete q.queue_id;return q;}});
  assert.equal(await reserveProduction(f.api,target,silent),'reserved');
  assert.equal(f.writes.length,3);
  assert.ok(f.reads.includes('/queues/'+id(12)));
 }
});
test('read-only check identifies safe partial reservation; resume creates only missing queue',async()=>{
 const f=fake({initialWorker:[worker()],initialQueue:[queue('payfence-renewals-dead',7)]});const logs=[];
 await assert.rejects(reserveProduction(f.api,{...target,create:false},x=>logs.push(x)),/Existing resources verified safe/);
 assert.ok(logs.some(x=>x.includes('payfence-renewals: missing')));assert.equal(f.writes.length,0);
 assert.equal(await reserveProduction(f.api,resume,silent),'reserved');
 assert.deepEqual(f.writes.map(x=>[x.path,x.body.queue_name]),[['/queues','payfence-renewals']]);
 assert.equal(await reserveProduction(f.api,resume,silent),'reserved');assert.equal(f.writes.length,1);
});
test('resume from tagged Worker with no queues creates two; without reservation tag or Worker never writes',async()=>{
 const f=fake({initialWorker:[worker()]});assert.equal(await reserveProduction(f.api,resume,silent),'reserved');
 assert.deepEqual(f.writes.map(x=>x.body.queue_name),['payfence-renewals-dead','payfence-renewals']);
 const wrong=worker();wrong.tags=[];
 for(const options of [{},{initialWorker:[wrong]},{initialQueue:[queue('payfence-renewals-dead',7)]}]){
  const f=fake(options);await assert.rejects(reserveProduction(f.api,resume,silent),/Partial|not a verified/);assert.equal(f.writes.length,0);
 }
});
test('resume refuses unpaused, connected, missing metadata or conflicting queue IDs without any writes',async()=>{
 for(const mutate of [q=>q.settings.delivery_paused=false,q=>q.producers_total_count=1,q=>delete q.consumers_total_count,q=>q.id=id(999),q=>q.consumers=[{}],q=>q.producers=null]){
  const f=fake({initialWorker:[worker()],initialQueue:[queue('payfence-renewals-dead',7)],queueDetails:q=>{mutate(q);return q;}});
  await assert.rejects(reserveProduction(f.api,resume,silent),/not a verified paused, unbound reservation/);assert.equal(f.writes.length,0);
 }
});
test('sparse POST is never retried and unsafe GET stops before second queue creation',async()=>{
 const f=fake({queueCreateResult:q=>({queue_id:q.queue_id}),queueDetails:q=>{q.settings.delivery_paused=false;return q;}});
 await assert.rejects(reserveProduction(f.api,target,silent),/paused=false, producers=0, consumers=0/);
 assert.equal(f.writes.length,2);
 await assert.rejects(reserveProduction(f.api,resume,silent),/paused=false/);assert.equal(f.writes.length,2);
});
test('a mismatched queue GET identity cannot be resumed or adopted',async()=>{
 const f=fake({initialWorker:[worker()],initialQueue:[queue('payfence-renewals-dead',7)],queueDetails:q=>({...q,queue_id:id(99)})});
 await assert.rejects(reserveProduction(f.api,resume,silent),/not a verified/);assert.equal(f.writes.length,0);
});
