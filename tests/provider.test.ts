import {afterEach,describe,expect,it,vi} from 'vitest';
import worker,{processRenewal,scheduleRenewals} from '../src/worker/index';
import type {Env} from '../src/worker/db';

const env:Env={
 APP_ORIGIN:'https://payfence.test',
 SUPABASE_URL:'https://example.supabase.co',
 SUPABASE_PUBLISHABLE_KEY:'example-publishable',
 SUPABASE_SERVICE_ROLE_KEY:'example-admin',
 BREVO_API_KEY:'example-brevo',
 BREVO_SENDER_EMAIL:'test@example.com'
};
const ctx={} as ExecutionContext;
const user={id:'00000000-0000-4000-8000-000000000001',email:'fixture@example.com',email_confirmed_at:'2026-12-29T00:00:00Z',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-12-29T00:00:00Z'};
const session={access_token:'test-access',refresh_token:'test-refresh',expires_in:3600,token_type:'bearer',user};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','X-Supabase-Api-Version':'2024-01-01'}});
async function request(path:string,method='GET',body?:unknown,cookie?:string,bindings:Env=env){
 const headers=new Headers({Origin:env.APP_ORIGIN!});if(body!==undefined)headers.set('Content-Type','application/json');if(cookie)headers.set('Cookie',cookie);
 return worker.fetch(new Request(env.APP_ORIGIN+'/api/'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),bindings,ctx);
}
type Call={url:string;method:string;headers:Headers;body:unknown;redirect?:RequestRedirect};
function mockProvider(handler:(c:Call)=>Response|Promise<Response>){
 const calls:Call[]=[];
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL|Request,init?:RequestInit)=>{
  const url=input instanceof Request?input.url:String(input);
  const call={url,method:init?.method||'GET',redirect:init?.redirect,headers:new Headers(init?.headers),body:typeof init?.body==='string'?JSON.parse(init.body):undefined};calls.push(call);
  return handler(call);
 }));
 return calls;
}
afterEach(()=>vi.unstubAllGlobals());
describe('Worker auth against simulated Supabase responses',()=>{
 it('issues protected session cookies, never returns access tokens to the client',async()=>{
  const calls=mockProvider(()=>json(session));
  const response=await request('auth/login','POST',{email:user.email,password:'example-password-long'});
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({email:user.email});
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  const cookies=response.headers.getSetCookie();
  expect(cookies).toHaveLength(2);
  for(const cookie of cookies){expect(cookie).toContain('HttpOnly');expect(cookie).toContain('Secure');expect(cookie).toContain('SameSite=Lax');expect(cookie).toContain('Path=/api');}
  expect(calls[0].url).toContain('/auth/v1/token?grant_type=password');
  expect(calls[0].headers.get('apikey')).toBe(env.SUPABASE_PUBLISHABLE_KEY);expect(calls[0].redirect).toBe('error');
 });
 it('rejects an unconfirmed email despite provider session response',async()=>{
  mockProvider(()=>json({...session,user:{...user,email_confirmed_at:null}}));
  const response=await request('auth/login','POST',{email:user.email,password:'example-password-long'});
  expect(response.status).toBe(401);
  expect(response.headers.getSetCookie()).toHaveLength(0);
 });
 it('validates recovery links and uses a token hash without exposing it in redirect',async()=>{
  const calls=mockProvider(()=>json(session));
  const preview=await request('auth/confirm?token_hash=sample-hash&type=recovery');
  expect(preview.status).toBe(200);expect(preview.headers.getSetCookie()).toHaveLength(0);
  expect(preview.headers.get('Cache-Control')).toBe('no-store');
  expect(preview.headers.get('Referrer-Policy')).toBe('strict-origin');
  expect(preview.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
  expect(await preview.text()).toContain('name="email"');
  expect(calls).toHaveLength(0);
  const response=await request('auth/confirm','POST',{token_hash:'sample-hash',type:'recovery',email:user.email});
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe(env.APP_ORIGIN+'/?auth=recovery');
  expect(calls[0].body).toMatchObject({token_hash:'sample-hash',type:'recovery'});
  const invalid=await request('auth/confirm?token_hash=sample-hash&type=unsupported');
  expect(invalid.headers.get('location')).toBe(env.APP_ORIGIN+'/?auth=invalid');
  expect(calls).toHaveLength(1);
 });
 it('refreshes an existing session and fails closed after invalid refresh',async()=>{
  const calls=mockProvider(()=>json(session));
  const response=await request('auth/refresh','POST',undefined,'pf_refresh=old-token');
  expect(response.status).toBe(200);
  expect(calls[0].body).toEqual({refresh_token:'old-token'});
  expect(response.headers.getSetCookie()).toHaveLength(2);
  vi.unstubAllGlobals();
  mockProvider(()=>json({code:'refresh_token_not_found',message:'Invalid refresh token'},400));
  const invalid=await request('auth/refresh','POST',undefined,'pf_refresh=bad-token');
  expect(invalid.status).toBe(401);
  expect(invalid.headers.getSetCookie().every(c=>/Max-Age=0/i.test(c))).toBe(true);
 });
 it('uses the bearer token to authenticate protected requests, not the server key',async()=>{
  const calls=mockProvider(()=>json(user));
  const response=await request('session','GET',undefined,'pf_access=test-access');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({email:user.email});
  expect(calls[0].headers.get('Authorization')).toBe('Bearer test-access');
  expect(calls[0].headers.get('apikey')).toBe(env.SUPABASE_PUBLISHABLE_KEY);expect(calls[0].redirect).toBe('error');
 });
});

describe('configured CAPTCHA and reminder capability',()=>{
 const protectedEnv={...env,TURNSTILE_SITE_KEY:'synthetic-site-key'};
 const credentials={email:user.email,password:'example-password-long'};
 it('requires a challenge before forwarding signup, login and recovery email requests',async()=>{
  const calls=mockProvider(()=>{throw Error('Provider must not be contacted');});
  for(const path of ['auth/signup','auth/login','auth/forgot']){
   const payload=path==='auth/forgot'?{email:user.email}:credentials;
   for(const token of [undefined,'','   ']){
    const response=await request(path,'POST',{...payload,captchaToken:token},undefined,protectedEnv);
    expect(response.status).toBe(400);
    expect(response.headers.getSetCookie()).toHaveLength(0);
   }
  }
  expect(calls).toHaveLength(0);
 });
 it('forwards the CAPTCHA token to Supabase for actual validation, and rejects provider refusal',async()=>{
  const calls=mockProvider(()=>json({code:'captcha_failed',message:'Captcha failed'},400));
  const response=await request('auth/login','POST',{...credentials,captchaToken:'synthetic-challenge'},undefined,protectedEnv);
  expect(response.status).toBe(401);
  expect(response.headers.getSetCookie()).toHaveLength(0);
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toMatchObject({gotrue_meta_security:{captcha_token:'synthetic-challenge'}});
 });
 it('does not attempt password confirmation or account deletion without a configured challenge',async()=>{
  const calls=mockProvider(c=>{if(c.url.endsWith('/auth/v1/user'))return json(user);throw Error('Unexpected privileged action');});
  const response=await request('account','DELETE',{password:credentials.password},'pf_access=test-access',protectedEnv);
  expect(response.status).toBe(400);expect(calls).toHaveLength(1);
 });
 it.each([
  ['invalid_credentials',400,403,'Password confirmation failed. Re-enter your PayFence password.'],
  ['captcha_failed',400,403,'Security check expired or failed. Complete a new check and try again.'],
  ['over_request_rate_limit',429,429,'Too many attempts. Wait a few minutes and try again.']
 ] as const)('never deletes or returns a refreshable 401 for failed reauthentication: %s',async(code,providerStatus,status,message)=>{
  const calls=mockProvider(c=>{
   if(c.url.endsWith('/auth/v1/user'))return json(user);
   if(c.url.includes('/auth/v1/token?grant_type=password'))return json({code,message:'Synthetic refusal'},providerStatus);
   throw Error('Unexpected privileged action');
  });
  const response=await request('account','DELETE',{password:credentials.password,captchaToken:'synthetic-challenge'},'pf_access=test-access',protectedEnv);
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({error:message});
  expect(response.headers.getSetCookie()).toHaveLength(0);
  expect(calls).toHaveLength(2);
  expect(calls[1].body).toMatchObject({email:user.email,password:credentials.password,gotrue_meta_security:{captcha_token:'synthetic-challenge'}});
 });
 it('deletes only after the same confirmed user reauthenticates with a fresh challenge',async()=>{
  const calls=mockProvider(c=>{
   if(c.url.endsWith('/auth/v1/user'))return json(user);
   if(c.url.includes('/auth/v1/token?grant_type=password'))return json(session);
   if(c.url.endsWith('/auth/v1/admin/users/'+user.id)&&c.method==='GET')return json(user);
   if(c.url.endsWith('/auth/v1/admin/users/'+user.id)&&c.method==='DELETE')return json({});
   throw Error('Unexpected privileged action');
  });
  const response=await request('account','DELETE',{password:credentials.password,captchaToken:'synthetic-challenge'},'pf_access=test-access',protectedEnv);
  expect(response.status).toBe(200);expect(calls).toHaveLength(4);
  expect(calls[3].method).toBe('DELETE');
  expect(calls[3].headers.get('apikey')).toBe(env.SUPABASE_SERVICE_ROLE_KEY);
  expect(response.headers.getSetCookie().every(c=>/Max-Age=0/i.test(c))).toBe(true);
 });
 it('rejects a mismatched reauthenticated user without deleting anyone',async()=>{
  const calls=mockProvider(c=>{
   if(c.url.endsWith('/auth/v1/user'))return json(user);
   if(c.url.includes('/auth/v1/token?grant_type=password'))return json({...session,user:{...user,id:'00000000-0000-4000-8000-000000000002'}});
   throw Error('Unexpected privileged action');
  });
  const response=await request('account','DELETE',{password:credentials.password,captchaToken:'synthetic-challenge'},'pf_access=test-access',protectedEnv);
  expect(response.status).toBe(403);expect(calls).toHaveLength(2);
 });
 it('reports configuration presence only and requires the complete reminder pipeline for opt-in',async()=>{
  const queue={sendBatch:vi.fn()} as unknown as Queue<{id:string}>;
  const full={...env,RENEWALS:queue};
  const res=await request('config','GET',undefined,undefined,full);
  expect(await res.json()).toEqual({configured:true,turnstileSiteKey:null,emailRemindersConfigured:true});
  const incomplete={...full,SUPABASE_SERVICE_ROLE_KEY:undefined};
  const missing=await request('config','GET',undefined,undefined,incomplete);
  expect(await missing.json()).toMatchObject({emailRemindersConfigured:false});
  const calls=mockProvider(c=>c.url.endsWith('/auth/v1/user')?json(user):new Response(null,{status:204}));
  const blocked=await request('preferences','PUT',{emailReminders:true,leadDays:3},'pf_access=test-access',incomplete);
  expect(blocked.status).toBe(503);expect(calls).toHaveLength(1);
  const off=await request('preferences','PUT',{emailReminders:false,leadDays:3},'pf_access=test-access',incomplete);
  expect(off.status).toBe(200);expect(calls).toHaveLength(3);
 });
});

describe('renewal delivery against simulated providers',()=>{
 const id='00000000-0000-4000-8000-000000000099';
 const claimed={id,email:'fixture@example.com',merchant:'Example service',amount:99,currency:'INR',renewal_date:'2027-01-02'};
 for(const [name,status,expected] of [['accepted',201,'sent'],['invalid recipient',400,'failed'],['provider unavailable',503,'uncertain'],['timeout',408,'uncertain']] as const){
  it('records '+name+' as '+expected,async()=>{
   const calls=mockProvider(c=>{
    if(c.url.includes('/rpc/claim_renewal'))return json([claimed]);
    if(c.url==='https://api.brevo.com/v3/smtp/email')return json({messageId:'example-message'},status);
    if(c.url.includes('/rest/v1/reminder_outbox'))return new Response(null,{status:204});
    throw Error('unexpected provider request');
   });
   await processRenewal(env,id);
   expect(calls).toHaveLength(3);
   expect(calls[0].body).toEqual({p_id:id});
   expect(calls[1].headers.get('api-key')).toBe(env.BREVO_API_KEY);
   expect(calls[2].url).toContain('state=eq.sending');
   expect(calls[2].body).toMatchObject({state:expected,provider_id:status===201?'example-message':null});
  });
 }
 it('includes Brevo sandbox drop header only for explicitly local synthetic delivery',async()=>{
  const sandbox={...env,APP_ORIGIN:'https://payfence-renewal-smoke.test',BREVO_SANDBOX:'YES'};
  const email='payfence-renewal-'+'a'.repeat(32)+'@example.com';
  const calls=mockProvider(c=>{
   if(c.url.includes('/rpc/claim_renewal'))return json([{...claimed,email}]);
   if(c.url==='https://api.brevo.com/v3/smtp/email')return json({messageId:'sandbox-accepted'},201);
   return new Response(null,{status:204});
  });
  await processRenewal(sandbox,id);
  expect(calls[1].body).toMatchObject({to:[{email}],headers:{'X-Sib-Sandbox':'drop'}});
  expect(calls[2].body).toMatchObject({state:'sent',provider_id:'sandbox-accepted'});
 });
 it('fails closed for sandbox configuration outside the local test origin',async()=>{
  const calls=mockProvider(()=>{throw Error('No provider calls permitted');});
  await expect(processRenewal({...env,BREVO_SANDBOX:'YES'},id)).rejects.toThrow('Brevo is not configured');
  expect(calls).toHaveLength(0);
 });
 it('blocks non-synthetic addresses in sandbox and makes no Brevo request',async()=>{
  const calls=mockProvider(c=>c.url.includes('/rpc/claim_renewal')?json([claimed]):new Response(null,{status:204}));
  await processRenewal({...env,APP_ORIGIN:'https://payfence-renewal-smoke.test',BREVO_SANDBOX:'YES'},id);
  expect(calls).toHaveLength(2);
  expect(calls[1].url).toContain('/rest/v1/reminder_outbox');
  expect(calls[1].body).toMatchObject({state:'failed',provider_id:null});
 });
 it('does not call an acceptance delivery without a provider message ID',async()=>{
  const calls=mockProvider(c=>{
   if(c.url.includes('/rpc/claim_renewal'))return json([claimed]);
   if(c.url==='https://api.brevo.com/v3/smtp/email')return json({},201);
   return new Response(null,{status:204});
  });
  await processRenewal(env,id);
  expect(calls[2].body).toMatchObject({state:'uncertain',provider_id:null});
 });
 it('does not call Brevo when SQL claim returned no row',async()=>{
  const calls=mockProvider(()=>json([]));
  await processRenewal(env,id);
  expect(calls).toHaveLength(1);
 });
 it('does not enqueue without complete delivery configuration',async()=>{
  const calls=mockProvider(()=>json([]));
  const sendBatch=vi.fn();
  await scheduleRenewals({...env,BREVO_API_KEY:undefined,RENEWALS:{sendBatch} as unknown as Queue<{id:string}>});
  expect(calls).toHaveLength(0);expect(sendBatch).not.toHaveBeenCalled();
 });
 it('chunks due renewal records into queue batches',async()=>{
  const rows=Array.from({length:201},(_,i)=>({id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0')}));
  mockProvider(()=>json(rows));
  const sendBatch=vi.fn().mockResolvedValue(undefined);
  await scheduleRenewals({...env,RENEWALS:{sendBatch} as unknown as Queue<{id:string}>});
  expect(sendBatch.mock.calls.map(args=>args[0].length)).toEqual([100,100,1]);
 });
});

describe('production authentication failure boundaries',()=>{
 const credentials={email:user.email,password:'synthetic-password'};
 it.each([['over_request_rate_limit',429,429],['request_timeout',400,503],['unexpected_failure',500,503]] as const)('distinguishes auth provider failure %s from bad credentials',async(code,providerStatus,wanted)=>{
  mockProvider(()=>json({code,message:'private provider details'},providerStatus));
  for(const path of ['auth/login','auth/signup','auth/forgot','session']){
   const r=await request(path,path==='session'?'GET':'POST',path==='session'?undefined:credentials,path==='session'?'pf_access=test-access':undefined);
   expect(r.status,path).toBe(wanted);
   expect(r.headers.getSetCookie()).toHaveLength(0);
   expect(await r.text()).not.toContain('private provider details');
  }
 });
 it.each([['over_request_rate_limit',429,429],['request_timeout',400,503],['validation_failed',400,503]] as const)('does not erase refresh cookies on non-session provider failures: %s',async(code,status,wanted)=>{
  mockProvider(()=>json({code,message:'Private provider details'},status));
  const r=await request('auth/refresh','POST',undefined,'pf_refresh=synthetic-refresh');
  expect(r.status).toBe(wanted);
  expect(r.headers.getSetCookie()).toHaveLength(0);
  expect(await r.text()).not.toContain('Private provider details');
 });
 it('preserves an email-link outage as unavailable, not an invalid link',async()=>{
  mockProvider(()=>json({code:'request_timeout',message:'Confidential provider information'},400));
  const r=await request('auth/confirm','POST',{token_hash:'synthetic-secret',type:'recovery',email:user.email});
  expect(r.status).toBe(303);
  expect(r.headers.get('location')).toBe(env.APP_ORIGIN+'/?auth=unavailable');
  expect(r.headers.getSetCookie()).toHaveLength(0);
 });
 it('signs out the local session and clears both cookies on confirmed revocation',async()=>{
  const calls=mockProvider(()=>new Response(null,{status:204}));
  const r=await request('auth/logout','POST',undefined,'pf_access=test-access; pf_refresh=test-refresh');
  expect(r.status).toBe(200);expect(await r.json()).toEqual({ok:true,revocationConfirmed:true});
  expect(calls).toHaveLength(1);expect(calls[0].url).toContain('/auth/v1/logout?scope=local');
  expect(calls[0].headers.get('Authorization')).toBe('Bearer test-access');
  expect(r.headers.getSetCookie()).toHaveLength(2);expect(r.headers.getSetCookie().every(c=>c.includes('Max-Age=0'))).toBe(true);
 });
 it('clears device cookies but does not claim remote revocation during an outage',async()=>{
  const calls=mockProvider(()=>json({code:'unexpected_failure',message:'Private details'},500));
  const r=await request('auth/logout','POST',undefined,'pf_access=test-access; pf_refresh=test-refresh');
  expect(r.status).toBe(200);expect(await r.json()).toEqual({ok:true,revocationConfirmed:false});
  expect(calls).toHaveLength(1);
  expect(r.headers.getSetCookie()).toHaveLength(2);expect(r.headers.getSetCookie().every(c=>c.includes('Max-Age=0'))).toBe(true);
 });
 it('attempts revocation through a fresh access token when the previous access token is expired',async()=>{
  const calls=mockProvider(c=>{
   if(c.url.includes('/auth/v1/token?grant_type=refresh_token'))return json(session);
   if(c.headers.get('Authorization')==='Bearer expired-token')return json({code:'bad_jwt',message:'Expired JWT'},401);
   return new Response(null,{status:204});
  });
  const r=await request('auth/logout','POST',undefined,'pf_access=expired-token; pf_refresh=test-refresh');
  expect(await r.json()).toEqual({ok:true,revocationConfirmed:true});
  expect(calls).toHaveLength(3);
  expect(calls[2].headers.get('Authorization')).toBe('Bearer test-access');
  expect(r.headers.getSetCookie().every(c=>c.includes('Max-Age=0'))).toBe(true);
 });
 it('allows local cookie clearing even when provider configuration is missing',async()=>{
  const calls=mockProvider(()=>{throw Error('Should not contact provider');});
  const r=await request('auth/logout','POST',undefined,'pf_access=test-access',{APP_ORIGIN:env.APP_ORIGIN});
  expect(await r.json()).toEqual({ok:true,revocationConfirmed:false});
  expect(calls).toHaveLength(0);expect(r.headers.getSetCookie()).toHaveLength(2);
 });
 it('will not present a truncated database list as a complete account',async()=>{
  const calls=mockProvider(c=>{
   if(c.url.endsWith('/auth/v1/user'))return json(user);
   return new Response('[]',{status:200,headers:{'Content-Type':'application/json','Content-Range':'*/1001'}});
  });
  const r=await request('subscriptions','GET',undefined,'pf_access=test-access');
  expect(r.status).toBe(503);
  expect(calls[1].headers.get('Prefer')).toContain('count=exact');
 });
 it('accepts an explicitly complete empty account',async()=>{
  mockProvider(c=>{
   if(c.url.endsWith('/auth/v1/user'))return json(user);
   return new Response('[]',{status:200,headers:{'Content-Type':'application/json','Content-Range':'*/0'}});
  });
  const r=await request('subscriptions','GET',undefined,'pf_access=test-access');
  expect(r.status).toBe(200);expect(await r.json()).toEqual({items:[]});
 });
});

describe('renewal queue validates upstream records before external delivery',()=>{
 const id='00000000-0000-4000-8000-000000000099';
 const valid={id,email:'fixture@example.com',merchant:'Fictional subscription',amount:10,currency:'INR',renewal_date:'2027-01-02'};
 it.each([null,{},[{...valid,id:'00000000-0000-4000-8000-000000000098'}],[{...valid,email:null}],[valid,valid]])('never delivers malformed claim %#',async(value)=>{
  const calls=mockProvider(()=>json(value));
  await expect(processRenewal(env,id)).rejects.toThrow('Invalid renewal claim');
  expect(calls).toHaveLength(1);
 });
 it('does not publish any batch when a scheduled response has an invalid record',async()=>{
  const sendBatch=vi.fn();mockProvider(()=>json([{id},{id:'invalid'}]));
  await expect(scheduleRenewals({...env,RENEWALS:{sendBatch} as unknown as Queue<{id:string}>})).rejects.toThrow('Renewal enqueue failed');
  expect(sendBatch).not.toHaveBeenCalled();
 });
});

describe('database quota conflicts',()=>{
 const entry={name:'Fictional subscription',amount:1,currency:'INR',cycle:'monthly',category:'Other',nextDate:'2099-01-15',status:'active',review:false,notes:''};
 it.each(['subscriptions','import'])('maps a concurrent quota denial for %s to a safe 409',async(path)=>{
  const calls=mockProvider(c=>{
   if(c.url.endsWith('/auth/v1/user'))return json(user);
   if(c.method==='HEAD')return new Response(null,{status:200,headers:{'Content-Range':'*/999'}});
   if(c.method==='GET')return new Response('[]',{status:200,headers:{'Content-Type':'application/json','Content-Range':'*/0'}});
   return json({code:'PF429',message:'Private database detail'},400);
  });
  const r=await request(path,'POST',path==='import'?{items:[entry]}:entry,'pf_access=test-access');
  expect(r.status).toBe(409);
  expect(await r.json()).toEqual({error:'Subscription limit reached.'});
  expect(calls.filter(c=>c.method==='POST')).toHaveLength(1);
 });
 it('refuses an incomplete count before creating a subscription',async()=>{
  const calls=mockProvider(c=>c.url.endsWith('/auth/v1/user')?json(user):new Response(null,{status:200}));
  const r=await request('subscriptions','POST',entry,'pf_access=test-access');
  expect(r.status).toBe(500);
  expect(calls.filter(c=>c.method==='POST')).toHaveLength(0);
 });
 it('refuses a truncated list before importing subscriptions',async()=>{
  const calls=mockProvider(c=>c.url.endsWith('/auth/v1/user')?json(user):new Response('[]',{status:200,headers:{'Content-Type':'application/json','Content-Range':'*/999'}}));
  const r=await request('import','POST',{items:[entry]},'pf_access=test-access');
  expect(r.status).toBe(500);
  expect(calls.filter(c=>c.method==='POST')).toHaveLength(0);
 });
});

describe('privacy export and stale account guard',()=>{
 const row={id:'00000000-0000-4000-8000-000000000002',user_id:user.id,quota_slot:1,name:'Synthetic subscription',amount:'12.00',currency:'INR',cycle:'monthly',category:'Other',next_date:'2027-01-01',status:'active',review:false,notes:'synthetic'};
 const counted=(data:unknown,total:number)=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json','Content-Range':'0-0/'+total}});
 it('exports only authenticated owner-facing data, using the scoped token and explicit owner filters',async()=>{
  const calls=mockProvider(c=>c.url.includes('/auth/v1/user')?json(user):c.url.includes('/subscriptions')?counted([row],1):json({email_reminders:true,lead_days:7}));
  const response=await request('account/export','GET',undefined,'pf_access=test-access');
  expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('no-store');
  const data=await response.json<{subscriptions:Record<string,unknown>[]}>();
  expect(data).toMatchObject({formatVersion:1,account:{email:user.email},preferences:{emailReminders:true,leadDays:7},subscriptions:[{id:row.id,name:row.name,amount:12}]});
  expect(data.subscriptions[0]).not.toHaveProperty('user_id');expect(data.subscriptions[0]).not.toHaveProperty('quota_slot');
  expect(JSON.stringify(data)).not.toContain('test-access');
  const dbCalls=calls.filter(c=>c.url.includes('/rest/v1/'));expect(dbCalls).toHaveLength(2);
  for(const c of dbCalls){expect(new URL(c.url).searchParams.get('user_id')).toBe('eq.'+user.id);expect(c.headers.get('Authorization')).toBe('Bearer test-access');expect(c.headers.get('apikey')).toBe(env.SUPABASE_PUBLISHABLE_KEY);}
 });
 it('denies anonymous exports before accessing the provider',async()=>{
  const calls=mockProvider(()=>{throw Error('Unexpected provider request');});
  expect((await request('account/export')).status).toBe(401);
  expect(calls).toHaveLength(0);
 });
 it('refuses incomplete subscription exports',async()=>{
  mockProvider(c=>c.url.includes('/auth/v1/user')?json(user):c.url.includes('/subscriptions')?counted([row],2):json({email_reminders:false,lead_days:3}));
  const response=await request('account/export','GET',undefined,'pf_access=test-access');expect(response.status).toBe(503);
  expect(await response.json()).not.toHaveProperty('subscriptions');
 });
 it('refuses malformed preferences instead of fabricating consent',async()=>{
  mockProvider(c=>c.url.includes('/auth/v1/user')?json(user):c.url.includes('/subscriptions')?counted([row],1):json({email_reminders:'true',lead_days:3}));
  expect((await request('account/export','GET',undefined,'pf_access=test-access')).status).toBe(503);
 });
 it.each([['subscriptions','GET'],['subscriptions','POST'],['account','DELETE'],['account/export','GET']])('denies stale account context before any records are read or modified: %s %s',async(path,method)=>{
  const calls=mockProvider(()=>json(user));
  const response=await worker.fetch(new Request(env.APP_ORIGIN+'/api/'+path,{method,headers:{Origin:env.APP_ORIGIN!,Cookie:'pf_access=test-access','X-PayFence-Account':encodeURIComponent('different@example.com')}}),env,ctx);
  expect(response.status).toBe(409);expect(await response.json()).toMatchObject({code:'account_changed'});
  expect(calls).toHaveLength(1);expect(calls[0].url).toContain('/auth/v1/user');
 });
});

describe('email confirmation session binding',()=>{
 it('rejects cross-origin submission before contacting the provider',async()=>{
  const calls=mockProvider(()=>json(session));
  const form=new URLSearchParams({type:'email',token_hash:'sample-hash',email:user.email});
  const r=await worker.fetch(new Request(env.APP_ORIGIN+'/api/auth/confirm',{method:'POST',headers:{Origin:'https://other.test'},body:form}),env,ctx);
  expect(r.status).toBe(403);expect(r.headers.getSetCookie()).toHaveLength(0);expect(calls).toHaveLength(0);
 });
 it('accepts a native same-origin form with matching email and a clean redirect',async()=>{
  const calls=mockProvider(()=>json(session));
  const form=new URLSearchParams({type:'email',token_hash:'sample-hash',email:user.email.toUpperCase()});
  const r=await worker.fetch(new Request(env.APP_ORIGIN+'/api/auth/confirm',{method:'POST',headers:{Origin:env.APP_ORIGIN!},body:form}),env,ctx);
  expect(r.status).toBe(303);expect(r.headers.get('location')).toBe(env.APP_ORIGIN+'/?auth=confirmed');
  expect(r.headers.getSetCookie()).toHaveLength(2);expect(calls).toHaveLength(1);
 });
 it('does not set or clear the browser cookies if the one-time link belongs to another email',async()=>{
  const calls=mockProvider(c=>c.url.includes('/logout')?new Response(null,{status:204}):json(session));
  const r=await request('auth/confirm','POST',{type:'email',token_hash:'sample-hash',email:'different@example.com'},'pf_access=existing');
  expect(r.status).toBe(303);expect(r.headers.get('location')).toBe(env.APP_ORIGIN+'/?auth=invalid');
  expect(r.headers.getSetCookie()).toHaveLength(0);
  expect(calls).toHaveLength(2);expect(calls[1].url).toContain('/logout?scope=local');
 });
 it('rejects missing email, markup in tokens and unsupported link types without consuming them',async()=>{
  const calls=mockProvider(()=>json(session));
  for(const body of [{type:'email',token_hash:'sample-hash'},{type:'email',token_hash:'"><script>alert(1)</script>',email:user.email},{type:'unsupported',token_hash:'sample-hash',email:user.email}]){
   const r=await request('auth/confirm','POST',body);expect(r.headers.get('location')).toBe(env.APP_ORIGIN+'/?auth=invalid');expect(r.headers.getSetCookie()).toHaveLength(0);
  }
  const get=await request('auth/confirm?type=email&token_hash=%22%3E%3Cscript%3E');
  expect(get.status).toBe(302);expect(calls).toHaveLength(0);
 });
});
