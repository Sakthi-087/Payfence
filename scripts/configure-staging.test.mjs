import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTarget,selectSecrets,isAccessChallenge,verifyAccess,permittedExistingSecrets} from './configure-staging.mjs';

const origin='https://payfence-staging.example.workers.dev',ref='abcdefghijklmnopqrst',account='1234567890abcdef1234567890abcdef';
const args=['--confirm-staging',origin,ref,account];
const target=parseTarget(args);
const fixture={SUPABASE_URL:'https://'+ref+'.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic_000000000000',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_synthetic_000000000000',APP_ORIGIN:'http://localhost:5173',BREVO_API_KEY:'never-upload',BREVO_SENDER_EMAIL:'not-real@example.com',TURNSTILE_SITE_KEY:'never-upload'};
const challenge=()=>new Response(null,{status:302,headers:{location:'https://test-org.cloudflareaccess.com/cdn-cgi/access/login/payfence-staging.example.workers.dev'}});
test('only allows explicit staging URL, project ref and account',()=>{
 assert.equal(target.origin,origin);
 for(const wrong of [[...args.slice(1)],['--confirm-staging','https://payfence.in',ref,account],['--confirm-staging','https://preview-payfence-staging.example.workers.dev',ref,account],['--confirm-staging',origin+'/',ref,account],['--confirm-staging',origin,ref,'unknown'],['--confirm-staging',origin,'unknown',account]])assert.throws(()=>parseTarget(wrong));
});
test('uses only four explicitly permitted values and replaces local origin',()=>{
 const s=selectSecrets(fixture,target);
 assert.deepEqual(Object.keys(s),['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SERVICE_ROLE_KEY','APP_ORIGIN']);
 assert.equal(s.APP_ORIGIN,origin);
});
test('refuses mismatched project, reversed or missing keys',()=>{
 for(const bad of [{...fixture,SUPABASE_URL:'https://production.supabase.co'},{...fixture,SUPABASE_PUBLISHABLE_KEY:fixture.SUPABASE_SERVICE_ROLE_KEY},{...fixture,SUPABASE_SERVICE_ROLE_KEY:''}])assert.throws(()=>selectSecrets(bad,target));
});
test('verifies correct Cloudflare Access challenge, not public, generic redirect or denial',()=>{
 assert.ok(isAccessChallenge(challenge()));
 for(const r of [new Response(null,{status:200}),new Response(null,{status:403}),new Response(null,{status:302,headers:{location:'https://evil.example/cdn-cgi/access/login/fake'}}),new Response(null,{status:302,headers:{location:'http://test.cloudflareaccess.com/cdn-cgi/access/login/fake'}})])assert.equal(isAccessChallenge(r),false);
});
test('requires Access for both page and API',async()=>{
 const seen=[];
 await verifyAccess(origin,async url=>{seen.push(url);return challenge();});
 assert.deepEqual(seen,[origin+'/',origin+'/api/config']);
 await assert.rejects(()=>verifyAccess(origin,async url=>url.endsWith('/api/config')?new Response(null,{status:200}):challenge()),/not verified/);
});
test('refuses unexpected pre-existing secret names',()=>{
 assert.doesNotThrow(()=>permittedExistingSecrets([]));
 assert.doesNotThrow(()=>permittedExistingSecrets([{name:'SUPABASE_URL'}]));
 assert.throws(()=>permittedExistingSecrets([{name:'BREVO_API_KEY'}]));
});
