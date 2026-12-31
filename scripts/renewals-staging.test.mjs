import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renewalTarget,renewalEnv,safeSandboxRequest} from './renewals-staging.mjs';
const ref='a'.repeat(20),origin='https://payfence-staging.test.workers.dev';
const target=renewalTarget(['--confirm-renewal-staging',origin,ref]);
const local={SUPABASE_URL:'https://'+ref+'.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_'+('a'.repeat(32)),SUPABASE_SERVICE_ROLE_KEY:'sb_secret_'+('b'.repeat(32)),BREVO_API_KEY:'xkeysib-'+('c'.repeat(32)),BREVO_SENDER_EMAIL:'verified@example.com'};
const env=renewalEnv(local,target);
const email='payfence-renewal-'+'a'.repeat(32)+'@example.com';
const valid={sender:{email:env.BREVO_SENDER_EMAIL,name:'PayFence'},to:[{email}],headers:{'X-Sib-Sandbox':'drop'},subject:'Upcoming subscription renewal',textContent:'Renewal test. PayFence does not block charges.'};
const req=body=>({method:'POST',redirect:'error',headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(body)});
const api='https://api.brevo.com/v3/smtp/email';
test('requires isolated staging target and explicit opt-in',()=>{
 assert.equal(target.realBrevo,false);
 assert.equal(renewalTarget(['--confirm-renewal-staging',origin,ref,'--brevo-sandbox']).realBrevo,true);
 for(const args of [[],['--confirm-renewal-staging','https://payfence.in',ref],['--confirm-renewal-staging',origin,ref,'--live'],['--confirm-renewal-staging',origin,'invalid']])assert.throws(()=>renewalTarget(args));
});
test('local test ignores real Brevo credentials unless sandbox explicitly requested',()=>{
 assert.equal(env.BREVO_API_KEY,'synthetic-brevo-key');
 assert.equal(env.BREVO_SANDBOX,'YES');
 assert.equal(env.APP_ORIGIN,'https://payfence-renewal-smoke.test');
 assert.equal(renewalEnv(local,{...target,realBrevo:true}).BREVO_API_KEY,local.BREVO_API_KEY);
 assert.throws(()=>renewalEnv({...local,BREVO_API_KEY:undefined},{...target,realBrevo:true}));
 assert.throws(()=>renewalEnv({...local,SUPABASE_URL:'https://other.supabase.co'},target));
});
test('sandbox guard refuses deliveries without exact drop header, key, synthetic address, or endpoint',()=>{
 assert.deepEqual(safeSandboxRequest(api,req(valid),email,env),valid);
 for(const body of [
 {...valid,headers:{}},{...valid,headers:{'X-Sib-Sandbox':'send'}},{...valid,to:[{email:'someone@example.org'}]},
 {...valid,to:[{email},{email:'someone@example.org'}]},{...valid,cc:[{email:'someone@example.org'}]},
 {...valid,sender:{email:'other@example.com',name:'PayFence'}},{...valid,to:[{email,name:'Extra'}]}
 ])assert.throws(()=>safeSandboxRequest(api,req(body),email,env));
 assert.throws(()=>safeSandboxRequest('https://other.example.com',req(valid),email,env));
 assert.throws(()=>safeSandboxRequest(api,{...req(valid),redirect:'follow'},email,env));
 assert.throws(()=>safeSandboxRequest(api,req(valid),'someone@example.org',env));
 assert.throws(()=>safeSandboxRequest(api,{...req(valid),headers:{'api-key':'wrong'}},email,env));
});
