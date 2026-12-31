import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifiedTarget,matchesBuild,matchesExport,scopedRequest,runChild,confirmEmailLink,rejectMismatchedRecovery} from './verified-staging-release.mjs';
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

const response=(status,headers={},cookies=[],body={})=>({status:()=>status,headers:()=>headers,headersArray:()=>cookies.map(value=>({name:'Set-Cookie',value})),json:async()=>body});
const goodCookies=['pf_access=synthetic; HttpOnly; Secure; SameSite=Lax','pf_refresh=synthetic; HttpOnly; Secure; SameSite=Lax'];
const assertion=(ok,label)=>assert.ok(ok,label);
test('signup and recovery previews do not establish sessions and require matching confirmation',async()=>{
 for(const type of ['email','recovery']){
  const calls=[],email='synthetic@example.com';let signedIn=false;
  const api=async(path,method,body)=>{
   calls.push({path,method,body});
   if(path==='/api/session')return signedIn?response(200,{},[],{email}):response(401);
   if(path.startsWith('/api/auth/confirm?'))return response(200,{'cache-control':'no-store'});
   assert.equal(path,'/api/auth/confirm');assert.equal(method,'POST');assert.deepEqual(body,{type,token_hash:'synthetic_hash',email});signedIn=true;
   return response(303,{location:origin+(type==='recovery'?'/?auth=recovery':'/?auth=confirmed')},goodCookies);
  };
  await confirmEmailLink(api,{origin},email,'synthetic_hash',type,assertion);
  assert.equal(calls.filter(c=>c.path.startsWith('/api/auth/confirm?')).length,2);
  assert.equal(calls.filter(c=>c.method==='POST').length,1);
 }
});
test('recovery refuses previews that set session cookies or are cacheable, before POST',async()=>{
 for(const bad of [response(200,{'cache-control':'no-store'},goodCookies),response(200,{'cache-control':'public'})]){
  let writes=0;
  const api=async(path,method)=>{if(method==='POST')writes++;return path==='/api/session'?response(401):bad;};
  await assert.rejects(confirmEmailLink(api,{origin},'synthetic@example.com','synthetic_hash','recovery',assertion),/preview/);assert.equal(writes,0);
 }
});
test('mismatched recovery must redirect invalid without issuing a session',async()=>{
 const api=async(path,method,body)=>{
  if(path==='/api/session')return response(401);
  assert.equal(method,'POST');assert.equal(body.type,'recovery');assert.equal(body.email,'wrong@example.com');
  return response(303,{location:origin+'/?auth=invalid'});
 };
 await rejectMismatchedRecovery(api,{origin},'wrong@example.com','synthetic_hash',assertion);
 await assert.rejects(rejectMismatchedRecovery(async()=>response(303,{location:origin+'/?auth=invalid'},goodCookies),{origin},'wrong@example.com','synthetic_hash',assertion),/Mismatched recovery/);
});
