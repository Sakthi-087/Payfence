import {test} from 'node:test';
import assert from 'node:assert/strict';
import {turnstileTarget,realSiteKey,validateTurnstileConfig,isCaptchaDenial,protectedRequest,rejectedWithoutSession} from './turnstile-staging.mjs';
const origin='https://payfence-staging.example.workers.dev',ref='abcdefghijklmnopqrst';
const args=['--confirm-turnstile-staging',origin,ref];
test('Turnstile test requires isolated staging target and opt-in',()=>{
 assert.deepEqual(turnstileTarget(args),{origin,ref});
 for(const bad of [[],args.slice(1),[args[0],'https://payfence.in',ref],[args[0],origin,'production'],[...args,'extra']])assert.throws(()=>turnstileTarget(bad));
});
test('Turnstile checks reject test keys, incomplete or email-enabled builds',()=>{
 const siteKey='0x4AAAAA_synthetic_site_key_only';
 assert.equal(realSiteKey(siteKey),true);
 for(const key of [null,'','1x00000000000000000000AA','2x00000000000000000000AB','3x00000000000000000000FF','invalid key'])assert.equal(realSiteKey(key),false);
 const config={configured:true,turnstileSiteKey:siteKey,emailRemindersConfigured:false};
 assert.doesNotThrow(()=>validateTurnstileConfig(config));
 for(const bad of [{...config,configured:false},{...config,turnstileSiteKey:'1x00000000000000000000AA'},{...config,emailRemindersConfigured:true},{configured:true,turnstileSiteKey:siteKey}])assert.throws(()=>validateTurnstileConfig(bad),/No fixtures created/);
});
test('require direct provider CAPTCHA-specific denial, not an unrelated error',()=>{
 assert.equal(isCaptchaDenial({error:{code:'captcha_failed'},data:{session:null}}),true);
 for(const result of [{error:{code:'invalid_credentials'}},{error:{code:'over_request_rate_limit'}},{data:{session:{access_token:'synthetic'}}},{error:{code:'captcha_failed'},data:{session:{}}}])assert.equal(isCaptchaDenial(result),false);
});
test('request uses only exact staging origin and requires denial without PayFence cookies',async()=>{
 const res=await protectedRequest(origin,'synthetic-access','auth/login','POST',{email:'fixture@example.com',password:'synthetic-password'},async(url,opts)=>{
  assert.equal(url,origin+'/api/auth/login');assert.equal(opts.redirect,'manual');assert.equal(opts.headers.Origin,origin);assert.equal(opts.headers['cf-access-token'],'synthetic-access');return new Response(null,{status:401});
 });
 assert.equal(rejectedWithoutSession(res,401),true);
 assert.equal(rejectedWithoutSession(new Response(null,{status:401,headers:{'set-cookie':'pf_access=synthetic'}}),401),false);
 assert.equal(rejectedWithoutSession(new Response(null,{status:200}),401),false);
});
