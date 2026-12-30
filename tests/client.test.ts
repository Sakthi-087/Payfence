import {afterEach,describe,expect,it,vi} from 'vitest';
import {api,service} from '../src/client';

const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
afterEach(()=>vi.unstubAllGlobals());

describe('session recovery and single-use authentication',()=>{
 it('never refreshes or replays an account deletion after a 401',async()=>{
  const fetcher=vi.fn().mockImplementation(()=>Promise.resolve(json({error:'Password confirmation failed.'},401)));
  vi.stubGlobal('fetch',fetcher);
  await expect(api('account','DELETE',{password:'synthetic-password',captchaToken:'synthetic-single-use-token'})).rejects.toThrow('Password confirmation failed.');
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith('/api/account',expect.objectContaining({method:'DELETE',redirect:'error'}));
 });
 it('still refreshes and retries an expired ordinary viewing session exactly once',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(json({error:'Session expired.'},401)).mockResolvedValueOnce(json({email:'fixture@example.com'})).mockResolvedValueOnce(json({email:'fixture@example.com'}));
  vi.stubGlobal('fetch',fetcher);
  await expect(service.session()).resolves.toEqual({email:'fixture@example.com'});
  expect(fetcher.mock.calls.map(call=>call[0])).toEqual(['/api/session','/api/auth/refresh','/api/session']);
 });
});

describe('startup error handling',()=>{
 it('preserves HTTP status without returning a fake configuration on HTML response',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('<html>Access login</html>',{status:200,headers:{'Content-Type':'text/html'}})));
  await expect(service.config()).rejects.toMatchObject({name:'ApiError',status:502,message:'Service unavailable.'});
 });
 it('preserves session outage as distinct from an expired cookie',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(json({error:'Service unavailable.'},503)));
  await expect(service.session()).rejects.toMatchObject({name:'ApiError',status:503});
 });
});

describe('refresh and logout uncertainty',()=>{
 it.each([503,429])('does not turn refresh HTTP %i into a signed-out session',async(status)=>{
  const fetcher=vi.fn().mockResolvedValueOnce(json({error:'Session expired.'},401)).mockResolvedValueOnce(json({error:'Provider outage'},status));
  vi.stubGlobal('fetch',fetcher);
  await expect(service.session()).rejects.toMatchObject({name:'ApiError',status});
  expect(fetcher).toHaveBeenCalledTimes(2);
 });
 it('does not replay a request on an invalid successful refresh response',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(json({error:'Session expired.'},401)).mockResolvedValueOnce(json({ok:true}));
  vi.stubGlobal('fetch',fetcher);
  await expect(service.session()).rejects.toMatchObject({name:'ApiError',status:503});
  expect(fetcher).toHaveBeenCalledTimes(2);
 });
 it('does not replay a password update even on a 401',async()=>{
  const fetcher=vi.fn().mockResolvedValue(json({error:'Session expired.'},401));vi.stubGlobal('fetch',fetcher);
  await expect(api('auth/password','POST',{password:'synthetic-password'})).rejects.toMatchObject({status:401});
  expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('rejects incomplete logout acknowledgment',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(json({ok:true})));
  await expect(service.logout()).rejects.toMatchObject({status:503});
 });
 it('distinguishes local logout from confirmed provider revocation',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(json({ok:true,revocationConfirmed:false})));
  await expect(service.logout()).resolves.toEqual({ok:true,revocationConfirmed:false});
 });
 it('reports interrupted network requests as temporary service failures',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new TypeError('Synthetic network failure')));
  await expect(service.logout()).rejects.toMatchObject({status:503});
 });
});

it('waits for an in-flight refresh before sending logout and does not replay it during sign-out',async()=>{
 let release!:()=>void;
 const waiting=new Promise<void>(r=>{release=r;});
 const calls:string[]=[];
 let refreshStarted!:()=>void;
 const started=new Promise<void>(r=>{refreshStarted=r;});
 const fetcher=vi.fn(async(input:string)=>{
  calls.push(input);
  if(input==='/api/session')return json({error:'Session expired.'},401);
  if(input==='/api/auth/refresh'){refreshStarted();await waiting;return json({email:'fixture@example.com'});}
  if(input==='/api/auth/logout')return json({ok:true,revocationConfirmed:true});
  throw Error('Unexpected fixture request');
 });
 vi.stubGlobal('fetch',fetcher);
 const session=service.session().catch(e=>e);
 await started;
 const logout=service.logout();
 await Promise.resolve();
 expect(calls).toEqual(['/api/session','/api/auth/refresh']);
 release();
 await expect(logout).resolves.toEqual({ok:true,revocationConfirmed:true});
 expect(await session).toMatchObject({status:401});
 expect(calls).toEqual(['/api/session','/api/auth/refresh','/api/auth/logout']);
});
