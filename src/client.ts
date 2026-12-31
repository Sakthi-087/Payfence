import {browserOnline} from './connectivity';
import type {Entry,Subscription,Preferences} from './shared/domain';
import {accountContext,checkSessionMarker,invalidateSession,publishSessionChange,sessionGeneration,withCookieLock} from './session-boundary';
export type Config={configured:boolean;turnstileSiteKey:string|null;emailRemindersConfigured:boolean};
export class ApiError extends Error{
 constructor(message:string,public readonly status:number,public readonly unconfirmed=false){super(message);this.name='ApiError';}
}
let refreshing:Promise<boolean>|null=null;
let loggingOut=false;
const unavailable=()=>new ApiError('Service temporarily unavailable. Try again later.',503);
const changed=()=>new ApiError('Your account session changed. Sign in again if needed.',409);
export const REQUEST_TIMEOUT_MS=30_000;
const uncertain=()=>new ApiError('Connection interrupted. The result could not be confirmed. Check the current state before trying again.',503,true);
async function safeFetch(path:string,options:RequestInit){
 if(!browserOnline())throw new ApiError('You are offline. Reconnect before trying again.',503);
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),REQUEST_TIMEOUT_MS);
 try{
  const response=await fetch(path,{...options,redirect:'error',signal:controller.signal});
  // Keep the deadline in force until the response body completes, not just headers.
  const text=await response.text();
  let result:unknown=null;try{result=JSON.parse(text);}catch{/* invalid response is handled by caller */}
  return {response,result};
 }catch{
  // Aborting a client request does not prove the server did not commit a write.
  if(options.method&&options.method!=='GET')throw uncertain();
  throw unavailable();
 }finally{clearTimeout(timeout);}
}
function ensureCurrent(epoch:number){checkSessionMarker();if(epoch!==sessionGeneration())throw changed();}
async function refresh(epoch:number,expected:string){
 if(!refreshing)refreshing=withCookieLock(async()=>{
  ensureCurrent(epoch);
  if(loggingOut)return false;
  const {response,result:payload}=await safeFetch('/api/auth/refresh',{method:'POST',credentials:'same-origin'});
  ensureCurrent(epoch);
  if(response.status===401)return false;
  if(response.status===429)throw new ApiError('Too many requests. Try again later.',429);
  if(!response.ok)throw unavailable();
  const result=payload as {email?:unknown}|null;
  ensureCurrent(epoch);
  if(!result||typeof result.email!=='string'||!result.email)throw unavailable();
  if(expected&&result.email!==expected){invalidateSession();throw changed();}
  return true;
 }).finally(()=>refreshing=null);
 return refreshing;
}
export async function api<T>(path:string,method='GET',body?:unknown,retry=true):Promise<T>{
 const prior=sessionGeneration();checkSessionMarker();
 if(prior!==sessionGeneration())throw changed();
 const epoch=sessionGeneration(),expected=accountContext();
 if(typeof window!=='undefined'&&!expected&&!path.startsWith('auth/')&&path!=='config'&&path!=='session')throw changed();
 const cookieAction=['auth/login','auth/logout','auth/password'].includes(path)||path==='account'&&method==='DELETE';
 const run=async():Promise<T>=>{
  ensureCurrent(epoch);
  const headers:Record<string,string>=body!==undefined?{'Content-Type':'application/json'}:{};
  if(expected&&(!path.startsWith('auth/')||path==='auth/password')&&path!=='config')headers['X-PayFence-Account']=encodeURIComponent(expected);
  const {response:res,result:payload}=await safeFetch('/api/'+path,{method,credentials:'same-origin',headers,body:body!==undefined?JSON.stringify(body):undefined});
  ensureCurrent(epoch);
  // Auth actions and single-use challenges are never automatically replayed.
  if(res.status===401&&retry&&!loggingOut&&!path.startsWith('auth/')&&path!=='account'){
   const renewed=await refresh(epoch,expected);
   if(renewed&&!loggingOut){ensureCurrent(epoch);return api<T>(path,method,body,false);}
  }
  const result=payload as {error?:string;code?:string;email?:unknown;ok?:unknown;revocationConfirmed?:unknown}|null;
  ensureCurrent(epoch);
  if(!res.ok){
   if(result?.code==='account_changed'||res.status===401&&expected&&!path.startsWith('auth/')&&path!=='account'&&!loggingOut)invalidateSession();
   throw new ApiError(typeof result?.error==='string'?result.error:'Request failed.',res.status);
  }
  if(!result||typeof result!=='object'||Array.isArray(result)){if(method!=='GET')throw uncertain();throw new ApiError('Service unavailable.',502);}
  if(path==='session'&&expected&&result.email!==expected){invalidateSession();throw changed();}
  if(path==='auth/login'&&typeof result.email==='string'&&result.email||
     path==='auth/logout'&&result.ok===true&&typeof result.revocationConfirmed==='boolean'||
     (path==='auth/password'||path==='account'&&method==='DELETE')&&result.ok===true)publishSessionChange();
  return result as T;
 };
 return cookieAction?withCookieLock(run):run();
}
export const service={
 config:()=>api<Config>('config'),
 session:()=>api<{email:string}>('session'),
 logout:async()=>{
  // Finish an already-started cookie rotation before clearing/revoking it.
  // A response from an earlier refresh must not reinstall cookies after logout.
  loggingOut=true;
  try{
   if(refreshing)await refreshing.catch(()=>false);
   const result=await api<{ok:boolean;revocationConfirmed:boolean}>('auth/logout','POST',undefined,false);
   if(result.ok!==true||typeof result.revocationConfirmed!=='boolean')throw unavailable();
   return result;
  }finally{loggingOut=false;}
 },
 list:()=>api<{items:Subscription[]}>('subscriptions'),
 save:async(entry:Entry,id?:string)=>{
  const result=await api<{item:Subscription}>('subscriptions'+(id?'/'+id:''),id?'PUT':'POST',entry);
  if(!result.item||typeof result.item.id!=='string'||!result.item.id||id&&result.item.id!==id||Object.keys(entry).some(key=>result.item[key as keyof Subscription]!==entry[key as keyof Entry]))throw uncertain();
  return result;
 },
 remove:async(id:string)=>{const result=await api<{ok:boolean}>('subscriptions/'+id,'DELETE');if(result.ok!==true)throw uncertain();return result;},
 import:async(items:Entry[])=>{const result=await api<{count:number}>('import','POST',{items});if(!Number.isInteger(result.count)||result.count<0||result.count>items.length)throw uncertain();return result;},
 preferences:()=>api<Preferences>('preferences'),
 setPreferences:async(p:Preferences)=>{const result=await api<Preferences>('preferences','PUT',p);if(result.emailReminders!==p.emailReminders||result.leadDays!==p.leadDays)throw uncertain();return result;},
 exportAccount:()=>api<unknown>('account/export')
};
