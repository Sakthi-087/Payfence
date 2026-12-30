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

describe('hosted heartbeat and emergency pause',()=>{
 const hosted={...env,APP_ORIGIN:'https://payfence-staging.example.workers.dev'};
 const scheduledTime=Date.parse('2026-12-30T00:00:00Z');
 it('records a hosted disabled scheduler without enqueue or mail',async()=>{
  const fetcher=vi.fn().mockResolvedValue(json(true));vi.stubGlobal('fetch',fetcher);
  const info=vi.spyOn(console,'info').mockImplementation(()=>{});
  await runScheduled({...hosted,BREVO_API_KEY:undefined},scheduledTime);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(String(fetcher.mock.calls[0][0])).toContain('/rpc/record_renewal_schedule');
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({p_scheduled_at:new Date(scheduledTime).toISOString(),p_state:'disabled',p_published:null});
  expect(info).toHaveBeenCalledExactlyOnceWith({event:'payfence_renewal_disabled'});
 });
 it('records success only after all queue publications finish',async()=>{
  const events:string[]=[];
  const fetcher=vi.fn(async(input:string)=>{
   if(String(input).endsWith('/enqueue_renewals')){events.push('enqueue');return json([{id}]);}
   events.push('heartbeat');return json(true);
  });
  vi.stubGlobal('fetch',fetcher);vi.spyOn(console,'info').mockImplementation(()=>{});
  await runScheduled({...hosted,RENEWALS:{sendBatch:async()=>{events.push('publish');}} as unknown as Queue<{id:string}>},scheduledTime);
  expect(events).toEqual(['enqueue','publish','heartbeat']);
 });
 it('reports failed publish, never success, and logs no payload',async()=>{
  const fetcher=vi.fn(async(input:string)=>String(input).endsWith('/enqueue_renewals')?json([{id}]):json(true));
  vi.stubGlobal('fetch',fetcher);
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  await expect(runScheduled({...hosted,RENEWALS:{sendBatch:async()=>{throw Error('private');}} as unknown as Queue<{id:string}>},scheduledTime)).rejects.toThrow('Renewal schedule failed');
  expect(JSON.parse((fetcher.mock.calls[1] as unknown as [string,RequestInit])[1].body as string).p_state).toBe('failed');
  expect(error).toHaveBeenCalledExactlyOnceWith({event:'payfence_renewal_schedule_failed'});
 });
 it('fails loudly on heartbeat failure but never re-publishes within the invocation',async()=>{
  const fetcher=vi.fn(async(input:string)=>String(input).endsWith('/enqueue_renewals')?json([{id}]):json({message:'private'},503));
  vi.stubGlobal('fetch',fetcher);vi.spyOn(console,'info').mockImplementation(()=>{});
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  await expect(runScheduled(hosted,scheduledTime)).rejects.toThrow('Renewal heartbeat failed');
  expect(hosted.RENEWALS!.sendBatch).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledExactlyOnceWith({event:'payfence_renewal_heartbeat_failed'});
 });
 it.each(['YES','','misspelled'])('pause %j is fail-closed for scheduler, queue and API config',async(value)=>{
  const fetcher=vi.fn().mockResolvedValue(json(true));vi.stubGlobal('fetch',fetcher);
  const paused={...hosted,RENEWAL_DELIVERY_PAUSED:value};
  vi.spyOn(console,'info').mockImplementation(()=>{});const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  await runScheduled(paused,scheduledTime);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetcher.mock.calls[0][1].body).p_state).toBe('paused');
  expect(hosted.RENEWALS!.sendBatch).not.toHaveBeenCalled();
  const msg={body:{id},retry:vi.fn(),ack:vi.fn()};
  const malformed={body:{id:'invalid'},retry:vi.fn(),ack:vi.fn()};
  await consumeRenewals({messages:[msg,malformed]} as unknown as MessageBatch<{id:string}>,paused);
  expect(msg.ack).toHaveBeenCalledOnce();expect(msg.retry).not.toHaveBeenCalled();
  expect(malformed.retry).toHaveBeenCalledOnce();expect(malformed.ack).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledExactlyOnceWith({event:'payfence_renewal_queue_paused',deferred:1,retried:1,invalid:1});
  const r=await worker.fetch(new Request(paused.APP_ORIGIN+'/api/config'),paused,ctx);
  expect((await r.json() as {emailRemindersConfigured:boolean}).emailRemindersConfigured).toBe(false);
 });
 it('local test origins cannot update the hosted heartbeat even with a timestamp',async()=>{
  const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);vi.spyOn(console,'info').mockImplementation(()=>{});
  await runScheduled({...env,BREVO_API_KEY:undefined},scheduledTime);
  expect(fetcher).not.toHaveBeenCalled();
 });
});
