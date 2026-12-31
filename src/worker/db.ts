import { createClient } from '@supabase/supabase-js';
import {z} from 'zod';
import {subscriptionSchema,type Entry,type Subscription} from '../shared/domain';
export type Env={
 SUPABASE_URL?:string;SUPABASE_PUBLISHABLE_KEY?:string;SUPABASE_SERVICE_ROLE_KEY?:string;APP_ORIGIN?:string;
 BREVO_API_KEY?:string;BREVO_SENDER_EMAIL?:string;BREVO_SANDBOX?:string;TURNSTILE_SITE_KEY?:string;RENEWAL_DELIVERY_PAUSED?:string;
 PAYFENCE_PRODUCTION_REF?:string;PAYFENCE_STAGING_REF?:string;PAYFENCE_PRODUCTION_ACTIVATION?:string;
 RENEWALS?:Queue<{id:string}>;ASSETS?:Fetcher;
};
// Auth redirects and cookies must use one canonical origin. Only loopback
// development is allowed to use HTTP; provider credentials never use HTTP.
export function validOrigin(value: string|undefined,allowLoopback=false){
 if(!value)return false;
 try{
  const url=new URL(value);
  return value===url.origin&&(url.protocol==='https:'||allowLoopback&&url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname));
 }catch{return false;}
}
// Canonical production cannot use ordinary staging configuration. Bind the
// independently verified project refs only during the reviewed production setup.
// This is an application interlock, not permission to enable a public route.
export function productionTargetAllowed(env:Env){
 const production=env.APP_ORIGIN==='https://payfence.in';
 const marked=env.PAYFENCE_PRODUCTION_REF!==undefined||env.PAYFENCE_PRODUCTION_ACTIVATION!==undefined;
 if(!production)return !marked;
 const p=env.PAYFENCE_PRODUCTION_REF,s=env.PAYFENCE_STAGING_REF;
 const ref=(value:string|undefined)=>typeof value==='string'&&/^[a-z0-9]{20}$/.test(value);
 const key=(value:string|undefined,prefix:string)=>typeof value==='string'&&value.startsWith(prefix)&&value.length>=24&&!/\s/.test(value);
 return Boolean(env.PAYFENCE_PRODUCTION_ACTIVATION==='YES'&&ref(p)&&ref(s)&&p!==s&&
  env.SUPABASE_URL===`https://${p}.supabase.co`&&key(env.SUPABASE_PUBLISHABLE_KEY,'sb_publishable_')&&key(env.SUPABASE_SERVICE_ROLE_KEY,'sb_secret_')&&
  typeof env.TURNSTILE_SITE_KEY==='string'&&/^0x[A-Za-z0-9_-]{15,}$/.test(env.TURNSTILE_SITE_KEY)&&env.BREVO_SANDBOX===undefined);
}
export function configured(env:Env){
 return Boolean(productionTargetAllowed(env)&&validOrigin(env.SUPABASE_URL)&&validOrigin(env.APP_ORIGIN,true)&&env.SUPABASE_PUBLISHABLE_KEY?.trim()&&!env.SUPABASE_PUBLISHABLE_KEY.startsWith('sb_secret_')&&env.SUPABASE_PUBLISHABLE_KEY!==env.SUPABASE_SERVICE_ROLE_KEY);
}
export const renewalSmokeOrigin='https://payfence-renewal-smoke.test';
export function validBrevoMode(env:Env){return env.BREVO_SANDBOX===undefined||env.BREVO_SANDBOX==='YES'&&env.APP_ORIGIN===renewalSmokeOrigin;}
// Presence is deliberately fail-closed, including an empty or mistyped value.
// Remove the binding only after the operator has reviewed pending work.
export function renewalDeliveryPaused(env:Env){return env.RENEWAL_DELIVERY_PAUSED!==undefined;}
export function reminderDeliveryConfigured(env:Env){return Boolean(!renewalDeliveryPaused(env)&&configured(env)&&env.SUPABASE_SERVICE_ROLE_KEY&&env.BREVO_API_KEY&&env.BREVO_SENDER_EMAIL&&env.RENEWALS&&validBrevoMode(env));}
// Prevent any SDK redirect from forwarding provider keys to a new host, and
// sanitize network exceptions before an SDK can log them.
function providerFetch(providerOrigin:string):typeof fetch{
 return async(input,init)=>{
  try{
   const target=new URL(input instanceof Request?input.url:String(input));
   if(target.origin!==providerOrigin)throw Error('Unexpected provider origin');
   const signal=init?.signal?AbortSignal.any([init.signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000);
   return await fetch(input,{...init,redirect:'error',signal});
  }catch{throw Error('Supabase request unavailable');}
 };
}
export function userClient(env:Env,token?:string){
 if(!configured(env))throw Error('Supabase is not configured.');
 return createClient(env.SUPABASE_URL!,env.SUPABASE_PUBLISHABLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:providerFetch(env.SUPABASE_URL!),...(token?{headers:{Authorization:'Bearer '+token}}:{})}});
}
export function adminClient(env:Env){
 if(!productionTargetAllowed(env)||!validOrigin(env.SUPABASE_URL)||!env.SUPABASE_SERVICE_ROLE_KEY||env.SUPABASE_SERVICE_ROLE_KEY===env.SUPABASE_PUBLISHABLE_KEY)throw Error('Server credentials are not configured.');
 return createClient(env.SUPABASE_URL!,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:providerFetch(env.SUPABASE_URL!)}});
}
export function toRow(s:Entry){return {name:s.name,amount:s.amount,currency:s.currency,cycle:s.cycle,category:s.category,next_date:s.nextDate,status:s.status,review:s.review,notes:s.notes};}
const storedSubscription=subscriptionSchema.safeExtend({id:z.uuid()});
export function fromRow(r:Record<string,unknown>):Subscription{
 // PostgreSQL numeric can be returned as a JSON number or a numeric string.
 // Do not coerce missing/null values, booleans, IDs or consent/review fields.
 const amount=typeof r.amount==='string'&&/^\d+(?:\.\d{1,2})?$/.test(r.amount)?Number(r.amount):r.amount;
 const parsed=storedSubscription.safeParse({id:r.id,name:r.name,amount,currency:r.currency,cycle:r.cycle,category:r.category,nextDate:r.next_date,status:r.status,review:r.review,notes:r.notes});
 if(!parsed.success)throw Error('Invalid stored subscription');
 return parsed.data;
}
