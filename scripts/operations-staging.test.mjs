import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationsTarget,assessOperations,snapshotFetch,readOperationsSnapshot,verifyOperationsEdge,operationStep} from './operations-staging.mjs';
const origin='https://payfence-staging.example.workers.dev',ref='abcdefghijklmnopqrst',db='https://'+ref+'.supabase.co';
const target={origin,ref,expected:'disabled'};
const clean={scheduler_state:'disabled',scheduler_age_seconds:900,scheduler_published:null,pending:0,overdue_pending:0,sending:0,stale_sending:0,failed:0,uncertain:0,accepted_last_24h:0};
test('operator command refuses production, extra args and wrong environment',()=>{
 assert.deepEqual(operationsTarget(['--confirm-staging-ops',origin,ref]),target);
 assert.equal(operationsTarget(['--confirm-staging-ops',origin,ref,'--expect-paused']).expected,'paused');
 for(const args of [[],['--confirm-staging-ops','https://payfence.in',ref],['--confirm-staging-ops',origin,'wrong'],['--confirm-staging-ops',origin,ref,'--enable-email']])assert.throws(()=>operationsTarget(args));
});
test('only expected, fresh, clean heartbeat is healthy; null is not success',()=>{
 assert.equal(assessOperations([clean],'disabled').ok,true);
 assert.equal(assessOperations([{...clean,scheduler_state:'success',scheduler_published:0}],'success').ok,true);
 assert.equal(assessOperations([{...clean,scheduler_state:'paused'}],'paused').ok,true);
 for(const s of [{...clean,scheduler_state:null,scheduler_age_seconds:null},{...clean,scheduler_age_seconds:2701},{...clean,scheduler_state:'failed'},{...clean,scheduler_state:'paused'}]){
  assert.equal(assessOperations([s],'disabled').ok,false);
 }
});
test('backlog, stale sending, and ambiguous/failed outcomes produce actionable non-success; strip extras',()=>{
 const report=assessOperations([{...clean,pending:1,overdue_pending:1,sending:1,stale_sending:1,failed:1,uncertain:2,private:'never output'}],'disabled');
 assert.equal(report.ok,false);assert.equal(report.issues.length,3);
 assert.equal('private' in report.snapshot,false);
});
test('malformed snapshots never pass',()=>{
 for(const rows of [null,[],[clean,clean],[{...clean,pending:'0'}],[{...clean,failed:-1}],[{...clean,overdue_pending:1}],[{...clean,scheduler_state:'success',scheduler_published:null}],[{...clean,scheduler_state:null}],[{...clean,scheduler_published:1}]])assert.throws(()=>assessOperations(rows,'disabled'));
});
test('only one exact read-only database endpoint can receive credentials',async()=>{
 const seen=[];const f=snapshotFetch(db,async(input,init)=>{seen.push([input,init]);return new Response('[]');});
 const rpc=db+'/rest/v1/rpc/renewal_operations_snapshot';
 await f(rpc,{method:'GET'});
 assert.equal(seen[0][1].redirect,'error');
 for(const [url,method] of [[rpc,'POST'],[db+'/rest/v1/subscriptions','GET'],[rpc+'?extra=1','GET'],['https://wrong.example/rest/v1/rpc/renewal_operations_snapshot','GET']]){
  await assert.rejects(f(url,{method}));
 }
 assert.equal(seen.length,1);
});
test('SDK actually performs a read-only GET and returns aggregate rows',async t=>{
 const calls=[];t.mock.method(globalThis,'fetch',async(input,init)=>{
  calls.push([String(input),init?.method,init?.redirect]);
  return new Response(JSON.stringify([clean]),{headers:{'content-type':'application/json'}});
 });
 const data=await readOperationsSnapshot({SUPABASE_URL:db,SUPABASE_SERVICE_ROLE_KEY:'sb_secret_synthetic_value'});
 assert.deepEqual(data,[clean]);
 assert.deepEqual(calls,[[db+'/rest/v1/rpc/renewal_operations_snapshot','GET','error']]);
});
const fakeAccess='https://example.cloudflareaccess.com/cdn-cgi/access/login/fixture';
function fakeEdge({publicHealth=false,badHealth=false,email=false}={}){
 return async(url,init)=>{
  const authenticated=Boolean(init?.headers?.['cf-access-token']);
  if(!authenticated&&!(publicHealth&&url.endsWith('/health')))return new Response(null,{status:302,headers:{location:fakeAccess}});
  return new Response(JSON.stringify(url.endsWith('/health')?{status:badHealth?'wrong':'ok'}:{configured:true,emailRemindersConfigured:email}),{headers:{'content-type':'application/json','cache-control':'no-store'}});
 };
}
test('edge requires all routes protected, exact liveness, and disabled hosted email',async()=>{
 await verifyOperationsEdge(target,'synthetic-token',fakeEdge());
 await assert.rejects(verifyOperationsEdge(target,'synthetic-token',fakeEdge({publicHealth:true})));
 await assert.rejects(verifyOperationsEdge(target,'synthetic-token',fakeEdge({badHealth:true})));
 await assert.rejects(verifyOperationsEdge(target,'synthetic-token',fakeEdge({email:true})));
});

test('pilot budget warns at 80% and exhaustion, only exposes safe counters, and rejects inconsistent metrics',()=>{
 const make=reserved=>[{...clean,budget_limit:100,budget_reserved:reserved,private:'never output'}];
 assert.equal(assessOperations(make(79),'disabled').ok,true);
 assert.match(assessOperations(make(80),'disabled').issues[0],/80%/);
 assert.match(assessOperations(make(100),'disabled').issues[0],/exhausted/);
 assert.deepEqual(assessOperations(make(100),'disabled').snapshot,{...clean,budget_limit:100,budget_reserved:100});
 for(const bad of [make(-1),make(101),[{...clean,budget_limit:100}],[{...clean,budget_reserved:1}],[{...clean,budget_limit:200,budget_reserved:1}]])assert.throws(()=>assessOperations(bad,'disabled'));
});

test('failed operation steps report fixed diagnostic labels and never echo provider exceptions',async()=>{
 const sensitive='https://example.cloudflareaccess.com/?token=synthetic-private-token';
 for(const fail of [()=>{throw Error(sensitive)},async()=>{throw Error(sensitive)}]){
  await assert.rejects(operationStep('Cloudflare CLI login failed.',fail),e=>e.message==='CHECK: Cloudflare CLI login failed. No credentials printed.'&&!e.message.includes(sensitive));
 }
 assert.equal(await operationStep('test',()=>7),7);
});
test('edge diagnostics distinguish public, network, unauthenticated, and schema failures safely',async()=>{
 await assert.rejects(verifyOperationsEdge(target,'synthetic-token',fakeEdge({publicHealth:true})),/health endpoint Access challenge not verified/);
 await assert.rejects(verifyOperationsEdge(target,'synthetic-token',fakeEdge({badHealth:true})),/liveness schema/);
 await assert.rejects(verifyOperationsEdge(target,'synthetic-token',fakeEdge({email:true})),/hosted email delivery disabled/);
 const trusted=fakeEdge();
 const withFailure=(path,result)=>async(url,init)=>url.endsWith(path)&&init?.headers?.['cf-access-token']?result():trusted(url,init);
 await assert.rejects(verifyOperationsEdge(target,'synthetic-token',withFailure('/health',()=>{throw Error('PRIVATE url token');})),e=>e.message.includes('Authenticated staging health request failed')&&!e.message.includes('PRIVATE'));
 const rejected=()=>new Response('PRIVATE provider body',{status:403});
 await assert.rejects(verifyOperationsEdge(target,'synthetic-token',withFailure('/health',rejected)),e=>/health response.*HTTP 403/.test(e.message)&&!e.message.includes('PRIVATE'));
 await assert.rejects(verifyOperationsEdge(target,'synthetic-token',withFailure('/config',rejected)),e=>/configuration response.*HTTP 403/.test(e.message)&&!e.message.includes('PRIVATE'));
});
