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
  expect(fetcher).toHaveBeenCalledWith('/api/account',expect.objectContaining({method:'DELETE'}));
 });
 it('still refreshes and retries an expired ordinary viewing session exactly once',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(json({error:'Session expired.'},401)).mockResolvedValueOnce(json({ok:true})).mockResolvedValueOnce(json({email:'fixture@example.com'}));
  vi.stubGlobal('fetch',fetcher);
  await expect(service.session()).resolves.toEqual({email:'fixture@example.com'});
  expect(fetcher.mock.calls.map(call=>call[0])).toEqual(['/api/session','/api/auth/refresh','/api/session']);
 });
});
