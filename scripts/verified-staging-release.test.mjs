import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifiedTarget,matchesBuild,matchesExport,scopedRequest,runChild} from './verified-staging-release.mjs';
const origin='https://payfence-staging.example.workers.dev',ref='abcdefghijklmnopqrst',account='a'.repeat(32);
const args=['--confirm-verified-staging-release',origin,ref,account];
test('requires explicit staging release target; verify-only is the only extra mode',()=>{
 assert.deepEqual(verifiedTarget(args),{origin,ref,account,verifyOnly:false});
 assert.equal(verifiedTarget([...args,'--verify-only']).verifyOnly,true);
 for(const invalid of [[],args.slice(1),[args[0],'https://payfence.in',ref,account],[...args,'--deploy'],[...args,'--verify-only','extra']])assert.throws(()=>verifiedTarget(invalid),/Usage:/);
});
test('asset matching refuses stale or empty builds',()=>{
 const js='<script src="/assets/index-abc123.js"></script>',css='<link href="/assets/index-def456.css">';
 assert.equal(matchesBuild(js+css,css+js),true);
 for(const old of ['',js,js+css.replace('def456','old'),'<!doctype html><h1>Access login</h1>'])assert.equal(matchesBuild(js+css,old),false);
 assert.equal(matchesBuild('', ''),false);
});
test('export check requires exact owner, complete records and no extra internal fields',()=>{
 const email='fixture@example.com',subscriptions=[{id:'fixture-id',name:'Fictional',amount:1}];
 const good={formatVersion:1,exportedAt:new Date().toISOString(),account:{email},subscriptions,preferences:{emailReminders:false,leadDays:7}};
 assert.equal(matchesExport(good,email,subscriptions,7),true);
 for(const bad of [{...good,account:{email:'other@example.com'}},{...good,subscriptions:[]},{...good,subscriptions:[{...subscriptions[0],user_id:'secret'}]},{...good,preferences:{emailReminders:true,leadDays:7}},{...good,token:'synthetic'},{...good,exportedAt:undefined}])assert.equal(matchesExport(bad,email,subscriptions,7),false);
});
test('request keeps credentials scoped to exact staging origin and never follows redirects',async()=>{
 let calls=0;
 const api=scopedRequest({fetch:async(url,opts)=>{
  calls++;assert.equal(url,origin+'/api/account/export');assert.equal(opts.maxRedirects,0);
  assert.equal(opts.headers['cf-access-token'],'synthetic');assert.equal(opts.headers.Origin,origin);assert.equal(opts.headers['X-PayFence-Account'],'fixture%40example.com');return 'ok';
 }},{origin},'synthetic');
 assert.equal(await api('/api/account/export','GET',undefined,'fixture@example.com'),'ok');
 for(const bad of ['https://evil.test/api/x','//evil.test/api/x','/api/../login','/assets/index.js'])await assert.rejects(()=>api(bad),/Unexpected/);
 assert.equal(calls,1);
});
test('child process failure stops the workflow',()=>{
 assert.doesNotThrow(()=>runChild('release-staging.mjs',[],(_cmd,_args,opts)=>{assert.equal(opts.stdio,'inherit');return {status:0};}));
 assert.throws(()=>runChild('release-staging.mjs',[],()=>({status:1})),/did not complete/);
});
