import type {Entry,Subscription,Preferences} from './shared/domain';
let refreshing:Promise<boolean>|null=null;
async function refresh(){if(!refreshing)refreshing=fetch('/api/auth/refresh',{method:'POST',credentials:'same-origin'}).then(r=>r.ok).catch(()=>false).finally(()=>refreshing=null);return refreshing;}
export async function api<T>(path:string,method='GET',body?:unknown,retry=true):Promise<T>{
 const res=await fetch('/api/'+path,{method,credentials:'same-origin',headers:body!==undefined?{'Content-Type':'application/json'}:{},body:body!==undefined?JSON.stringify(body):undefined});
 // Password-confirmed deletion is never automatically replayed: the challenge is single-use.
 if(res.status===401&&retry&&!['auth/login','auth/signup','auth/forgot','auth/refresh','account'].includes(path)&&await refresh())return api<T>(path,method,body,false);
 const result=await res.json().catch(()=>({error:'Service unavailable.'})) as {error?:string};
 if(!res.ok)throw new Error(result.error||'Request failed.');
 return result as T;
}
export const service={
 config:()=>api<{configured:boolean;turnstileSiteKey:string|null;emailRemindersConfigured:boolean}>('config'),
 session:()=>api<{email:string}>('session'),
 list:()=>api<{items:Subscription[]}>('subscriptions'),
 save:(entry:Entry,id?:string)=>api<{item:Subscription}>('subscriptions'+(id?'/'+id:''),id?'PUT':'POST',entry),
 remove:(id:string)=>api('subscriptions/'+id,'DELETE'),
 import:(items:Entry[])=>api<{count:number}>('import','POST',{items}),
 preferences:()=>api<Preferences>('preferences'),
 setPreferences:(p:Preferences)=>api<Preferences>('preferences','PUT',p)
};
