import {describe,it,expect,vi} from 'vitest';
import {adminClient,configured,reminderDeliveryConfigured} from '../src/worker/db';
import worker from '../src/worker/index';
const env={APP_ORIGIN:'https://payfence.test'};
const ctx={} as ExecutionContext;
describe('edge API fail-closed',()=>{
 it('reports unconfigured account services, without leaking secrets',async()=>{const r=await worker.fetch(new Request(env.APP_ORIGIN+'/api/config'),env,ctx);expect(r.status).toBe(200);expect(await r.json()).toEqual({configured:false,turnstileSiteKey:null,emailRemindersConfigured:false});expect(r.headers.get('cache-control')).toBe('no-store');});
 it('rejects cross-origin mutations',async()=>{const r=await worker.fetch(new Request(env.APP_ORIGIN+'/api/auth/signup',{method:'POST',headers:{Origin:'https://bad.example','Content-Type':'application/json'},body:'{}'}),env,ctx);expect(r.status).toBe(403);});
 it('does not offer fake authentication if backend missing',async()=>{const r=await worker.fetch(new Request(env.APP_ORIGIN+'/api/subscriptions'),env,ctx);expect(r.status).toBe(503);});
 it('rejects unauthenticated database routes when configured',async()=>{const r=await worker.fetch(new Request(env.APP_ORIGIN+'/api/subscriptions'),{...env,SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'example'},ctx);expect(r.status).toBe(401);});
});

describe('canonical hostname and provider configuration',()=>{
 const full={...env,SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'synthetic-public',SUPABASE_SERVICE_ROLE_KEY:'synthetic-server'};
 it('rejects alternate hostnames before serving account routes',async()=>{
  const r=await worker.fetch(new Request('https://alternate.test/api/auth/confirm?type=email&token_hash=synthetic'),full,ctx);
  expect(r.status).toBe(403);expect(r.headers.getSetCookie()).toHaveLength(0);
 });
 it.each([
  {APP_ORIGIN:'http://payfence.test'},
  {APP_ORIGIN:'https://payfence.test/path'},
  {SUPABASE_URL:'http://example.supabase.co'},
  {SUPABASE_URL:'https://example.supabase.co/?x=1'},
  {SUPABASE_PUBLISHABLE_KEY:'synthetic-server'},
  {SUPABASE_PUBLISHABLE_KEY:'sb_secret_synthetic'}
 ])('fails closed on unsafe configuration %#',async(overrides)=>{
  const r=await worker.fetch(new Request(env.APP_ORIGIN+'/api/config'),{...full,...overrides},ctx);
  expect(r.status).toBe(200);
  expect(await r.json()).toMatchObject({configured:false,emailRemindersConfigured:false});
 });
 it('supports canonical loopback HTTP during development',async()=>{
  const r=await worker.fetch(new Request('http://localhost:5173/api/config'),{...full,APP_ORIGIN:'http://localhost:5173'},ctx);
  expect(r.status).toBe(200);expect(await r.json()).toMatchObject({configured:true});
 });
});

describe('canonical production target interlock',()=>{
 const production='abcdefghijklmnopqrst',staging='zyxwvutsrqponmlkjihg';
 const actual={APP_ORIGIN:'https://payfence.in',SUPABASE_URL:`https://${production}.supabase.co`,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_'+('a'.repeat(32)),SUPABASE_SERVICE_ROLE_KEY:'sb_secret_'+('b'.repeat(32)),TURNSTILE_SITE_KEY:'0x'+('a'.repeat(24)),PAYFENCE_PRODUCTION_ACTIVATION:'YES',PAYFENCE_PRODUCTION_REF:production,PAYFENCE_STAGING_REF:staging};
 it('requires explicit activation, a distinct matching production project, modern keys and real-format Turnstile key',()=>{
  expect(configured(actual)).toBe(true);
  for(const overrides of [
   {PAYFENCE_PRODUCTION_ACTIVATION:undefined},{PAYFENCE_PRODUCTION_ACTIVATION:'yes'},
   {PAYFENCE_PRODUCTION_REF:undefined},{PAYFENCE_STAGING_REF:undefined},{PAYFENCE_STAGING_REF:production},
   {SUPABASE_URL:`https://${staging}.supabase.co`},{SUPABASE_URL:'https://wrong.example'},
   {SUPABASE_SERVICE_ROLE_KEY:undefined},{SUPABASE_PUBLISHABLE_KEY:'legacy-jwt-key'},
   {TURNSTILE_SITE_KEY:'1x00000000000000000000AA'},{TURNSTILE_SITE_KEY:undefined},
   {BREVO_SANDBOX:'YES'},{APP_ORIGIN:'https://payfence-staging.test.workers.dev'}
  ]){
   const invalid={...actual,...overrides};
   expect(configured(invalid)).toBe(false);expect(reminderDeliveryConfigured(invalid)).toBe(false);expect(()=>adminClient(invalid)).toThrow();
  }
 });
 it('an accidental canonical production deployment cannot contact the provider or expose account routes',async()=>{
  const spy=vi.spyOn(globalThis,'fetch').mockRejectedValue(new Error('unexpected network request'));
  try{
   const invalid={...actual,PAYFENCE_PRODUCTION_ACTIVATION:undefined,SUPABASE_URL:`https://${staging}.supabase.co`};
   const cfg=await worker.fetch(new Request(actual.APP_ORIGIN+'/api/config'),invalid,ctx);
   expect(await cfg.json()).toMatchObject({configured:false,emailRemindersConfigured:false});
   const res=await worker.fetch(new Request(actual.APP_ORIGIN+'/api/subscriptions'),invalid,ctx);
   expect(res.status).toBe(503);expect(spy).not.toHaveBeenCalled();
  }finally{spy.mockRestore();}
 });
});
