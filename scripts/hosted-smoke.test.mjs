import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hostedTarget,assertEmptyProject,extractAccessToken,acquireAccessToken,verifyCliAccess,localBuildAssets} from './hosted-smoke.mjs';
const origin='https://payfence-staging.example.workers.dev',ref='abcdefghijklmnopqrst';
const args=['--confirm-hosted-staging',origin,ref];
test('only explicit staging URL and project allowed',()=>{
 assert.deepEqual(hostedTarget(args),{origin,ref});
 for(const bad of [[],['--confirm-hosted-staging','https://payfence.in',ref],['--confirm-hosted-staging',origin+'/',ref],['--confirm-hosted-staging','https://test-payfence-staging.example.workers.dev',ref],['--confirm-hosted-staging',origin,'production'],[...args,'extra']])assert.throws(()=>hostedTarget(bad),/Usage:/);
});
function database({count=0,users=[],error=null}={}){
 return {from:()=>({select:async()=>({count,error})}),auth:{admin:{listUsers:async()=>({data:{users},error})}}};
}
test('empty-project guard permits only an empty schema and Auth user list',async()=>{
 await assertEmptyProject(database());
 for(const bad of [database({count:1}),database({users:[{id:'fixture'}]}),database({error:new Error('provider error')}),database({count:null})])await assert.rejects(()=>assertEmptyProject(bad),/must be empty/);
});

function fakeToken(claim={}){
 const payload={iss:'https://test.cloudflareaccess.com',exp:Math.floor(Date.now()/1000)+600,aud:['app-fixture'],...claim};
 return 'eyJhbGciOiJSUzI1NiJ9.'+Buffer.from(JSON.stringify(payload)).toString('base64url')+'.synthetic_signature';
}
test('accepts only an unexpired app token from the Cloudflare CLI without logging it',()=>{
 const token=fakeToken();
 assert.equal(extractAccessToken('\n'+token+'\n'),token);
 for(const bad of ['',token+'\n'+token,fakeToken({exp:1}),fakeToken({iss:'https://example.org'}),fakeToken({aud:null})])assert.throws(()=>extractAccessToken(bad),/CHECK:/);
 const got=acquireAccessToken(origin,(cmd,args,opts)=>{
   assert.equal(cmd,'cloudflared');assert.deepEqual(args,['access','login',origin]);assert.deepEqual(opts.stdio,['ignore','pipe','pipe']);return {status:0,stdout:token};
 });
 assert.equal(got,token);
 assert.throws(()=>acquireAccessToken(origin,()=>({error:{code:'ENOENT'}})),/missing/);
});
test('scopes the CLI token to the exact protected API without following redirects',async()=>{
 const token=fakeToken();
 await verifyCliAccess(origin,token,async (u,opts)=>{assert.equal(u,origin+'/api/config');assert.equal(opts.headers['cf-access-token'],token);assert.equal(opts.redirect,'manual');return Response.json({configured:true,turnstileSiteKey:null});});
 await assert.rejects(()=>verifyCliAccess(origin,token,async()=>new Response(null,{status:302})),/not accepted/);
 await assert.rejects(()=>verifyCliAccess(origin,token,async()=>Response.json({configured:false})),/Expected connected/);
});

test('local asset diagnostics report only fingerprinted bundle names, never arbitrary URLs or query strings',()=>{
 const html='<script type="module" src="/assets/index-abc_123.js"></script><link rel="stylesheet" href="/assets/index-def456.css"><link href="/assets/index-def456.css"><script src="https://example.org/assets/private.js"></script><script src="/assets/secret.js?token=private"></script>';
 assert.deepEqual(localBuildAssets(html),['index-abc_123.js','index-def456.css']);
});
