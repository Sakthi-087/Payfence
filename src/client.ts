import type {Entry,Subscription,Preferences} from './shared/domain';
export type Config={configured:boolean;turnstileSiteKey:string|null;emailRemindersConfigured:boolean};
export class ApiError extends Error{
 constructor(message:string,public readonly status:number){super(message);this.name='ApiError';}
}
let refreshing:Promise<boolean>|null=null;
let loggingOut=false;
const unavailable=()=>new ApiError('Service temporarily unavailable. Try again later.',503);
async function safeFetch(path:string,options:RequestInit){try{return await fetch(path,{...options,redirect:'error'});}catch{throw unavailable();}}
async function refresh(){
 if(!refreshing)refreshing=(async()=>{
  const response=await safeFetch('/api/auth/refresh',{method:'POST',credentials:'same-origin'});
  if(response.status===401)return false;
  if(response.status===429)throw new ApiError('Too many requests. Try again later.',429);
  if(!response.ok)throw unavailable();
  const result=await response.json().catch(()=>null) as {email?:unknown}|null;
  if(!result||typeof result.email!=='string'||!result.email)throw unavailable();
  return true;
 })().finally(()=>refreshing=null);
 return refreshing;
}
export async function api<T>(path:string,method='GET',body?:unknown,retry=true):Promise<T>{
 const res=await safeFetch('/api/'+path,{method,credentials:'same-origin',headers:body!==undefined?{'Content-Type':'application/json'}:{},body:body!==undefined?JSON.stringify(body):undefined});
 // Auth actions and single-use challenges are never automatically replayed.
 if(res.status===401&&retry&&!loggingOut&&!path.startsWith('auth/')&&path!=='account'&&await refresh()&&!loggingOut)return api<T>(path,method,body,false);
 const result=await res.json().catch(()=>null) as {error?:string}|null;
 if(!res.ok)throw new ApiError(typeof result?.error==='string'?result.error:'Request failed.',res.status);
 if(!result||typeof result!=='object'||Array.isArray(result))throw new ApiError('Service unavailable.',502);
 return result as T;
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
 save:(entry:Entry,id?:string)=>api<{item:Subscription}>('subscriptions'+(id?'/'+id:''),id?'PUT':'POST',entry),
 remove:(id:string)=>api('subscriptions/'+id,'DELETE'),
 import:(items:Entry[])=>api<{count:number}>('import','POST',{items}),
 preferences:()=>api<Preferences>('preferences'),
 setPreferences:(p:Preferences)=>api<Preferences>('preferences','PUT',p)
};
