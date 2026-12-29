import type {Entry,Subscription,Preferences} from './shared/domain';
export type Config={configured:boolean;turnstileSiteKey:string|null;emailRemindersConfigured:boolean};
export class ApiError extends Error{
 constructor(message:string,public readonly status:number){super(message);this.name='ApiError';}
}
let refreshing:Promise<boolean>|null=null;
async function refresh(){if(!refreshing)refreshing=fetch('/api/auth/refresh',{method:'POST',credentials:'same-origin'}).then(r=>r.ok).catch(()=>false).finally(()=>refreshing=null);return refreshing;}
export async function api<T>(path:string,method='GET',body?:unknown,retry=true):Promise<T>{
 const res=await fetch('/api/'+path,{method,credentials:'same-origin',headers:body!==undefined?{'Content-Type':'application/json'}:{},body:body!==undefined?JSON.stringify(body):undefined});
 // Password-confirmed deletion is never automatically replayed: the challenge is single-use.
 if(res.status===401&&retry&&!['auth/login','auth/signup','auth/forgot','auth/refresh','account'].includes(path)&&await refresh())return api<T>(path,method,body,false);
 const result=await res.json().catch(()=>null) as {error?:string}|null;
 if(!res.ok)throw new ApiError(typeof result?.error==='string'?result.error:'Request failed.',res.status);
 if(!result||typeof result!=='object')throw new ApiError('Service unavailable.',502);
 return result as T;
}
export const service={
 config:()=>api<Config>('config'),
 session:()=>api<{email:string}>('session'),
 list:()=>api<{items:Subscription[]}>('subscriptions'),
 save:(entry:Entry,id?:string)=>api<{item:Subscription}>('subscriptions'+(id?'/'+id:''),id?'PUT':'POST',entry),
 remove:(id:string)=>api('subscriptions/'+id,'DELETE'),
 import:(items:Entry[])=>api<{count:number}>('import','POST',{items}),
 preferences:()=>api<Preferences>('preferences'),
 setPreferences:(p:Preferences)=>api<Preferences>('preferences','PUT',p)
};
