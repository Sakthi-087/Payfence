import {afterEach,describe,expect,it,vi} from 'vitest';
import worker,{runScheduled,consumeRenewals} from '../src/worker/index';
import type {Env} from '../src/worker/db';

const origin='https://payfence.test';
const env:Env={
 APP_ORIGIN:origin,SUPABASE_URL:'https://example.supabase.co',
 SUPABASE_PUBLISHABLE_KEY:'synthetic-public',SUPABASE_SERVICE_ROLE_KEY:'synthetic-private',
 BREVO_API_KEY:'synthetic-brevo',BREVO_SENDER_EMAIL:'fixture@example.com',
 RENEWALS:{sendBatch:vi.fn().mockResolvedValue(undefined)} as unknown as Queue<{id:string}>
};
const ctx={} as ExecutionContext;
const id='00000000-0000-4000-8000-000000000099';
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();vi.clearAllMocks();});

describe('production operational signals',()=>{
 it('liveness exposes only status and never touches the database or provider',async()=>{
  const fetcher=vi.fn(()=>{throw Error('Unexpected network call');});
  vi.stubGlobal('fetch',fetcher);
  for(const bindings of [{},env]){
   const response=await worker.fetch(new Request(origin+'/api/health'),bindings,ctx);
   expect(response.status).toBe(200);
   expect(await response.json()).toEqual({status:'ok'});
   expect(response.headers.get('cache-control')).toBe('no-store');
  }
  expect(fetcher).not.toHaveBeenCalled();
 });
 it('scheduled event reports only number of queued jobs, not payload or keys',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(json([{id}])));
  const info=vi.spyOn(console,'info').mockImplementation(()=>{});
  await runScheduled(env);
  expect(env.RENEWALS!.sendBatch).toHaveBeenCalledWith([{body:{id}}]);
  expect(info).toHaveBeenCalledExactlyOnceWith({event:'payfence_renewal_scheduled',enqueued:1});
 });
 it('disabled schedule makes no network calls and reports disabled, not success',async()=>{
  const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  const info=vi.spyOn(console,'info').mockImplementation(()=>{});
  await runScheduled({...env,BREVO_API_KEY:undefined});
  expect(fetcher).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledExactlyOnceWith({event:'payfence_renewal_disabled'});
 });
 it('scheduled errors produce a fixed failure signal without provider details',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(json({message:'private-provider-details'},500)));
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  await expect(runScheduled(env)).rejects.toThrow('Renewal schedule failed');
  expect(error).toHaveBeenCalledExactlyOnceWith({event:'payfence_renewal_schedule_failed'});
 });
 it('invalid queue payload retries toward DLQ without touching provider; valid no-op is acknowledged',async()=>{
  const fetcher=vi.fn().mockResolvedValue(json([]));vi.stubGlobal('fetch',fetcher);
  const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  const malformed={body:{id:'private-malformed-payload'},retry:vi.fn(),ack:vi.fn()};
  const valid={body:{id},retry:vi.fn(),ack:vi.fn()};
  await consumeRenewals({messages:[malformed,valid]} as unknown as MessageBatch<{id:string}>,env);
  expect(malformed.retry).toHaveBeenCalledOnce();expect(malformed.ack).not.toHaveBeenCalled();
  expect(valid.ack).toHaveBeenCalledOnce();expect(valid.retry).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledExactlyOnceWith({event:'payfence_renewal_queue',acknowledged:1,retried:1,invalid:1});
 });
});
