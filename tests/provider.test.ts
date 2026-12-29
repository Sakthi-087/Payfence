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
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
async function request(path:string,method='GET',body?:unknown,cookie?:string){
 const headers=new Headers({Origin:env.APP_ORIGIN!});if(body!==undefined)headers.set('Content-Type','application/json');if(cookie)headers.set('Cookie',cookie);
 return worker.fetch(new Request(env.APP_ORIGIN+'/api/'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env,ctx);
}
type Call={url:string;method:string;headers:Headers;body:unknown};
function mockProvider(handler:(c:Call)=>Response|Promise<Response>){
 const calls:Call[]=[];
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL|Request,init?:RequestInit)=>{
  const url=input instanceof Request?input.url:String(input);
  const call={url,method:init?.method||'GET',headers:new Headers(init?.headers),body:typeof init?.body==='string'?JSON.parse(init.body):undefined};calls.push(call);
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
  expect(calls[0].headers.get('apikey')).toBe(env.SUPABASE_PUBLISHABLE_KEY);
 });
 it('rejects an unconfirmed email despite provider session response',async()=>{
  mockProvider(()=>json({...session,user:{...user,email_confirmed_at:null}}));
  const response=await request('auth/login','POST',{email:user.email,password:'example-password-long'});
  expect(response.status).toBe(401);
  expect(response.headers.getSetCookie()).toHaveLength(0);
 });
 it('validates recovery links and uses a token hash without exposing it in redirect',async()=>{
  const calls=mockProvider(()=>json(session));
  const response=await request('auth/confirm?token_hash=sample-hash&type=recovery');
  expect(response.status).toBe(302);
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
  expect(calls[0].headers.get('apikey')).toBe(env.SUPABASE_PUBLISHABLE_KEY);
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
  const rows=Array.from({length:201},(_,i)=>({id:String(i)}));
  mockProvider(()=>json(rows));
  const sendBatch=vi.fn().mockResolvedValue(undefined);
  await scheduleRenewals({...env,RENEWALS:{sendBatch} as unknown as Queue<{id:string}>});
  expect(sendBatch.mock.calls.map(args=>args[0].length)).toEqual([100,100,1]);
 });
});
