import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeApi,reservationArgs,parseCredential,completeList,reserveProduction,assertDormantWorker,assertPausedQueue} from './reserve-production.mjs';
const id=n=>n.toString(16).padStart(32,'0');
const account=id(1), target={account,create:true}, silent=()=>{};
const worker=(name='payfence',n=4)=>({id:id(n),name,deployed_on:null,subdomain:{enabled:false,previews_enabled:false},tags:['payfence-private-reservation-v1'],references:{domains:[],queues:[],workers:[]},logpush:false,tail_consumers:[]});
const queue=(queue_name,n)=>({queue_name,queue_id:id(n),settings:{delivery_paused:true},producers_total_count:0,consumers_total_count:0,producers:[],consumers:[]});
function fake({initialWorker=[],initialQueue=[],change,failAt}={}){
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
   const q=queue(body.queue_name,10+writes.length);queues.push(q);return {result:q};
  }
  reads.push(path);
  if(path==='')return {result:{id:account}};
  if(path==='/workers/workers/'+id(4))return {result:worker()};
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
