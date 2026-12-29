import { createClient } from '@supabase/supabase-js';
import type {Entry,Subscription} from '../shared/domain';
export type Env={
 SUPABASE_URL?:string;SUPABASE_PUBLISHABLE_KEY?:string;SUPABASE_SERVICE_ROLE_KEY?:string;APP_ORIGIN?:string;
 BREVO_API_KEY?:string;BREVO_SENDER_EMAIL?:string;BREVO_SANDBOX?:string;TURNSTILE_SITE_KEY?:string;
 RENEWALS?:Queue<{id:string}>;ASSETS?:Fetcher;
};
export function configured(env:Env){return Boolean(env.SUPABASE_URL&&env.SUPABASE_PUBLISHABLE_KEY&&env.APP_ORIGIN);}
export const renewalSmokeOrigin='https://payfence-renewal-smoke.test';
export function validBrevoMode(env:Env){return env.BREVO_SANDBOX===undefined||env.BREVO_SANDBOX==='YES'&&env.APP_ORIGIN===renewalSmokeOrigin;}
export function reminderDeliveryConfigured(env:Env){return Boolean(configured(env)&&env.SUPABASE_SERVICE_ROLE_KEY&&env.BREVO_API_KEY&&env.BREVO_SENDER_EMAIL&&env.RENEWALS&&validBrevoMode(env));}
export function userClient(env:Env,token?:string){
 if(!configured(env))throw Error('Supabase is not configured.');
 return createClient(env.SUPABASE_URL!,env.SUPABASE_PUBLISHABLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:token?{headers:{Authorization:'Bearer '+token}}:undefined});
}
export function adminClient(env:Env){
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)throw Error('Server credentials are not configured.');
 return createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}
export function toRow(s:Entry){return {name:s.name,amount:s.amount,currency:s.currency,cycle:s.cycle,category:s.category,next_date:s.nextDate,status:s.status,review:s.review,notes:s.notes};}
export function fromRow(r:Record<string,unknown>):Subscription{return {id:String(r.id),name:String(r.name),amount:Number(r.amount),currency:r.currency as Entry['currency'],cycle:r.cycle as Entry['cycle'],category:r.category as Entry['category'],nextDate:String(r.next_date),status:r.status as Entry['status'],review:Boolean(r.review),notes:String(r.notes||'')};}
