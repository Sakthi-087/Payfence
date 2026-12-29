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
