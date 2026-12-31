import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it,vi} from 'vitest';

const source=readFileSync(new URL('../public/offline-worker.js',import.meta.url),'utf8');
const origin='https://payfence.example.test';
function harness(network:ReturnType<typeof vi.fn>){
 let listener!:(event:{request:unknown;respondWith:(response:Promise<Response>)=>void})=>void;
 // No Cache Storage, IndexedDB, or client APIs are provided to this worker.
 runInNewContext(source,{self:{location:{origin},addEventListener:(event:string,callback:typeof listener)=>{expect(event).toBe('fetch');listener=callback;}},fetch:network,Response});
 return (url=origin+'/',method='GET',mode='navigate')=>{
  const respondWith=vi.fn();
  listener({request:{url,method,mode},respondWith});
  return respondWith;
 };
}

describe('network-only offline home fallback',()=>{
 it.each([
  [origin+'/api/session','GET','navigate'],
  [origin+'/api/account/export','GET','navigate'],
  [origin+'/?auth=recovery','GET','navigate'],
  [origin+'/?token=disposable-fixture','GET','navigate'],
  [origin+'/cdn-cgi/access/login','GET','navigate'],
  [origin+'/assets/index-example.js','GET','cors'],
  [origin+'/privacy.html','GET','navigate'],
  [origin+'/','POST','navigate'],
  [origin+'/','GET','cors'],
  ['https://elsewhere.example/','GET','navigate']
 ])('does not intercept %s %s %s',(url,method,mode)=>{
  const network=vi.fn(),dispatch=harness(network);
  expect(dispatch(url,method,mode)).not.toHaveBeenCalled();
  expect(network).not.toHaveBeenCalled();
 });

 it.each([200,302,401,403,429,503])('passes HTTP %i through unchanged',async status=>{
  const response=new Response('network fixture',{status,headers:{'Cache-Control':'no-store'}});
  const network=vi.fn().mockResolvedValue(response);
  const dispatch=harness(network),result=dispatch();
  expect(result).toHaveBeenCalledTimes(1);
  expect(network).toHaveBeenCalledWith({url:origin+'/',method:'GET',mode:'navigate'});
  expect(await result.mock.calls[0][0]).toBe(response);
 });

 it('returns only a generic no-store, script-free page on network rejection',async()=>{
  const network=vi.fn().mockRejectedValue(new TypeError('Unreachable'));
  const respond=harness(network)();
  const response:Response=await respond.mock.calls[0][0];
  expect(response.status).toBe(503);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
  const html=await response.text();
  expect(html).toContain("You're not connected");
  expect(html).toContain('href="/"');
  expect(html).not.toMatch(/<script|<form|<iframe|\/api\/|https?:\/\//i);
  expect(network).toHaveBeenCalledTimes(1);
 });
});
