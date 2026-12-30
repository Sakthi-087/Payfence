import {describe,it,expect} from 'vitest';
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
