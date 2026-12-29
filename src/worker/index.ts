import {Hono} from 'hono';
import {getCookie,setCookie,deleteCookie} from 'hono/cookie';
import {bodyLimit} from 'hono/body-limit';
import type {Context} from 'hono';
import {z} from 'zod';
import {subscriptionSchema,preferencesSchema,defaultPrefs, fingerprint} from '../shared/domain';
import {configured,reminderDeliveryConfigured,validBrevoMode,userClient,adminClient,toRow,fromRow,type Env} from './db';
import type {Session} from '@supabase/supabase-js';
type Bindings={Bindings:Env;Variables:{token:string;userId:string;email:string}};
type C=Context<Bindings>;
const app=new Hono<Bindings>();
const creds=z.object({email:z.email().max(254),password:z.string().min(12).max(128),captchaToken:z.string().max(4096).optional()});
const emailSchema=z.object({email:z.email().max(254),captchaToken:z.string().max(4096).optional()});
const origin=(c:C)=>c.env.APP_ORIGIN||new URL(c.req.url).origin;
const secure=(c:C)=>origin(c).startsWith('https://');
function cookies(c:C,s:Session){const options={httpOnly:true,secure:secure(c),sameSite:'Lax' as const,path:'/api'};setCookie(c,'pf_access',s.access_token,{...options,maxAge:Math.max(60,s.expires_in)});setCookie(c,'pf_refresh',s.refresh_token,{...options,maxAge:30*86400});}
function clear(c:C){deleteCookie(c,'pf_access',{path:'/api',secure:secure(c)});deleteCookie(c,'pf_refresh',{path:'/api',secure:secure(c)});}
const access=(c:C)=>getCookie(c,'pf_access');
// Supabase Auth verifies challenge tokens with the configured Turnstile secret.
// The Worker also rejects missing tokens whenever its public site key is present.
const missingChallenge=(c:C,token?:string)=>Boolean(c.env.TURNSTILE_SITE_KEY&&!token?.trim());
const json=async<T>(c:C,schema:z.ZodType<T>)=>{const parsed=schema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return null;return parsed.data;};
app.use('/api/*',async(c,next)=>{c.header('Cache-Control','no-store');c.header('X-Content-Type-Options','nosniff');c.header('Referrer-Policy','no-referrer');if(!['GET','HEAD','OPTIONS'].includes(c.req.method)&&c.req.header('Origin')!==origin(c))return c.json({error:'Invalid request origin.'},403);await next();});
app.use('/api/*',bodyLimit({maxSize:256*1024,onError:c=>c.json({error:'Request exceeds 256 KB.'},413)}));
app.get('/api/health',c=>c.json({status:'ok'}));
app.get('/api/config',c=>c.json({configured:configured(c.env),turnstileSiteKey:c.env.TURNSTILE_SITE_KEY||null,emailRemindersConfigured:reminderDeliveryConfigured(c.env)}));
app.use('/api/*',async(c,next)=>{if(!configured(c.env))return c.json({error:'Connect Supabase before using a real account.'},503);await next();});
app.post('/api/auth/signup',async c=>{const x=await json(c,creds);if(!x)return c.json({error:'Use a valid email and password of at least 12 characters.'},400);if(missingChallenge(c,x.captchaToken))return c.json({error:'Complete the security check and try again.'},400);const {error}=await userClient(c.env).auth.signUp({email:x.email,password:x.password,options:{emailRedirectTo:origin(c),captchaToken:x.captchaToken}});if(error)return c.json({error:'Unable to register. Check your information and try again.'},400);return c.json({message:'Check your email to confirm your account.'});});
app.post('/api/auth/login',async c=>{const x=await json(c,creds);if(!x)return c.json({error:'Enter a valid email and password.'},400);if(missingChallenge(c,x.captchaToken))return c.json({error:'Complete the security check and try again.'},400);const {data,error}=await userClient(c.env).auth.signInWithPassword({email:x.email,password:x.password,options:{captchaToken:x.captchaToken}});if(error||!data.session||!data.user?.email_confirmed_at)return c.json({error:'Invalid credentials or unconfirmed email.'},401);cookies(c,data.session);return c.json({email:data.user.email});});
app.post('/api/auth/forgot',async c=>{const x=await json(c,emailSchema);if(!x)return c.json({error:'Enter a valid email address.'},400);if(missingChallenge(c,x.captchaToken))return c.json({error:'Complete the security check and try again.'},400);const {error}=await userClient(c.env).auth.resetPasswordForEmail(x.email,{redirectTo:origin(c),captchaToken:x.captchaToken});if(error&&error.status===429)return c.json({error:'Too many requests. Try later.'},429);return c.json({message:'If an account exists, a reset email will arrive shortly.'});});
app.get('/api/auth/confirm',async c=>{const token_hash=c.req.query('token_hash'),type=c.req.query('type');if(!token_hash||token_hash.length>1024||!['email','signup','recovery'].includes(type||''))return c.redirect(origin(c)+'/?auth=invalid');const {data,error}=await userClient(c.env).auth.verifyOtp({token_hash,type:type as 'email'|'signup'|'recovery'});if(error||!data.session)return c.redirect(origin(c)+'/?auth=invalid');cookies(c,data.session);return c.redirect(origin(c)+(type==='recovery'?'/?auth=recovery':'/'));});
app.post('/api/auth/refresh',async c=>{const refresh_token=getCookie(c,'pf_refresh');if(!refresh_token)return c.json({error:'Sign in to continue.'},401);const {data,error}=await userClient(c.env).auth.refreshSession({refresh_token});if(error||!data.session||!data.user?.email_confirmed_at){clear(c);return c.json({error:'Session expired.'},401);}cookies(c,data.session);return c.json({email:data.user.email});});
app.post('/api/auth/logout',async c=>{let token=access(c);if(!token){const refresh_token=getCookie(c,'pf_refresh');if(refresh_token){const {data}=await userClient(c.env).auth.refreshSession({refresh_token});token=data.session?.access_token;}}if(token)await userClient(c.env,token).auth.admin.signOut(token,'local');clear(c);return c.json({ok:true});});
app.use('/api/*',async(c,next)=>{const token=access(c);if(!token)return c.json({error:'Sign in to continue.'},401);const {data,error}=await userClient(c.env).auth.getUser(token);if(error||!data.user?.email_confirmed_at)return c.json({error:'Session expired or email unverified.'},401);c.set('token',token);c.set('userId',data.user.id);c.set('email',data.user.email||'');await next();});
app.get('/api/session',c=>c.json({email:c.get('email')}));
app.post('/api/auth/password',async c=>{const x=await json(c,z.object({password:z.string().min(12).max(128)}));if(!x)return c.json({error:'Password must contain 12–128 characters.'},400);const response=await fetch(c.env.SUPABASE_URL+'/auth/v1/user',{method:'PUT',headers:{apikey:c.env.SUPABASE_PUBLISHABLE_KEY!,Authorization:'Bearer '+c.get('token'),'Content-Type':'application/json'},body:JSON.stringify({password:x.password})});if(!response.ok)return c.json({error:'Password update failed. Request a fresh recovery link.'},400);return c.json({ok:true});});
app.get('/api/subscriptions',async c=>{const {data,error}=await userClient(c.env,c.get('token')).from('subscriptions').select('*').order('next_date').limit(1000);if(error)return c.json({error:'Unable to load subscriptions.'},500);return c.json({items:data.map(fromRow)});});
app.post('/api/subscriptions',async c=>{const x=await json(c,subscriptionSchema);if(!x)return c.json({error:'Check subscription fields.'},400);const client=userClient(c.env,c.get('token'));const {count,error:countError}=await client.from('subscriptions').select('id',{head:true,count:'exact'});if(countError)return c.json({error:'Unable to check account limit.'},500);if((count??0)>=1000)return c.json({error:'Subscription limit reached.'},409);const {data,error}=await client.from('subscriptions').insert(toRow(x)).select('*').single();if(error)return c.json({error:error.code==='23505'?'This subscription already exists.':'Unable to save subscription.'},error.code==='23505'?409:500);return c.json({item:fromRow(data)},201);});
app.post('/api/import',async c=>{const x=await json(c,z.object({items:z.array(subscriptionSchema).min(1).max(200)}));if(!x)return c.json({error:'Import 1–200 valid subscriptions.'},400);const client=userClient(c.env,c.get('token'));const {data:current,error:e}=await client.from('subscriptions').select('*').limit(1000);if(e)return c.json({error:'Unable to check existing entries.'},500);const keys=new Set(current.map(r=>fingerprint(fromRow(r))));const unique=x.items.filter(s=>{const key=fingerprint(s);if(keys.has(key))return false;keys.add(key);return true;});if(current.length+unique.length>1000)return c.json({error:'Subscription limit reached.'},409);if(!unique.length)return c.json({count:0});const {data,error}=await client.from('subscriptions').upsert(unique.map(toRow),{onConflict:'user_id,normalized_name,amount,currency,cycle,next_date',ignoreDuplicates:true}).select('id');if(error)return c.json({error:'Unable to import subscriptions.'},500);return c.json({count:data.length},201);});
app.put('/api/subscriptions/:id',async c=>{const id=z.uuid().safeParse(c.req.param('id'));const x=await json(c,subscriptionSchema);if(!id.success||!x)return c.json({error:'Invalid subscription.'},400);const {data,error}=await userClient(c.env,c.get('token')).from('subscriptions').update(toRow(x)).eq('id',id.data).select('*').maybeSingle();if(error)return c.json({error:'Unable to update subscription.'},400);if(!data)return c.json({error:'Subscription not found.'},404);return c.json({item:fromRow(data)});});
app.delete('/api/subscriptions/:id',async c=>{const id=z.uuid().safeParse(c.req.param('id'));if(!id.success)return c.json({error:'Invalid subscription.'},400);const {data,error}=await userClient(c.env,c.get('token')).from('subscriptions').delete().eq('id',id.data).select('id').maybeSingle();if(error)return c.json({error:'Unable to delete subscription.'},500);if(!data)return c.json({error:'Subscription not found.'},404);return c.json({ok:true});});
app.get('/api/preferences',async c=>{const {data,error}=await userClient(c.env,c.get('token')).from('preferences').select('*').maybeSingle();if(error)return c.json({error:'Unable to load preferences.'},500);return c.json(data?{emailReminders:data.email_reminders,leadDays:data.lead_days}:defaultPrefs);});
app.put('/api/preferences',async c=>{const x=await json(c,preferencesSchema);if(!x)return c.json({error:'Invalid reminder preferences.'},400);if(x.emailReminders&&!reminderDeliveryConfigured(c.env))return c.json({error:'Email delivery is not configured yet.'},503);const {error}=await userClient(c.env,c.get('token')).from('preferences').upsert({user_id:c.get('userId'),email_reminders:x.emailReminders,lead_days:x.leadDays});if(error)return c.json({error:'Unable to save preferences.'},500);return c.json(x);});
app.delete('/api/account',async c=>{
 const x=await json(c,z.object({password:z.string().min(12).max(128),captchaToken:z.string().max(4096).optional()}));
 if(!x)return c.json({error:'Confirm your current password.'},400);
 if(missingChallenge(c,x.captchaToken))return c.json({error:'Complete the security check and try again.'},400);
 const {data,error}=await userClient(c.env).auth.signInWithPassword({email:c.get('email'),password:x.password,options:{captchaToken:x.captchaToken}});
 // The current session was authenticated above; a failed step-up is not a
 // session-expiry response. Never invite the client to replay a CAPTCHA token.
 if(error?.code==='captcha_failed')return c.json({error:'Security check expired or failed. Complete a new check and try again.'},403);
 if(error?.status===429)return c.json({error:'Too many attempts. Wait a few minutes and try again.'},429);
 if(error&&(!error.status||error.status>=500))return c.json({error:'Password confirmation temporarily unavailable. Try again later.'},503);
 if(error||!data.session||!data.user?.email_confirmed_at||data.user.id!==c.get('userId'))return c.json({error:'Password confirmation failed. Re-enter your PayFence password.'},403);
 const removed=await adminClient(c.env).auth.admin.deleteUser(c.get('userId'));
 if(removed.error)return c.json({error:'Account deletion failed.'},500);
 clear(c);return c.json({ok:true});
});
app.notFound(c=>c.json({error:'Not found.'},404));
app.onError((_e,c)=>{console.error({event:'payfence_api_error'});return c.json({error:'Service temporarily unavailable.'},500);});
export async function scheduleRenewals(env:Env){
 if(!env.RENEWALS||!reminderDeliveryConfigured(env))return 0;
 const {data,error}=await adminClient(env).rpc('enqueue_renewals');
 if(error||!Array.isArray(data))throw Error('Renewal enqueue failed');
 for(let i=0;i<data.length;i+=100)await env.RENEWALS.sendBatch(data.slice(i,i+100).map((row:{id:string})=>({body:{id:row.id}})));
 return data.length;
}
export async function processRenewal(env:Env,id:string){
 if(!env.BREVO_API_KEY||!env.BREVO_SENDER_EMAIL||!validBrevoMode(env))throw Error('Brevo is not configured');
 const db=adminClient(env);
 const {data,error}=await db.rpc('claim_renewal',{p_id:id});
 if(error)throw Error('Claim failed');
 const r=data?.[0];if(!r)return;
 let state='uncertain',providerId:string|null=null;
 // Sandbox runs are local and restricted to generated non-deliverable recipients.
 const sandbox=env.BREVO_SANDBOX==='YES';
 if(sandbox&&!/^payfence-renewal-[0-9a-f]{32}@example\.com$/.test(r.email))state='failed';
 else try{
  const response=await fetch('https://api.brevo.com/v3/smtp/email',{
   method:'POST',headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json'},
   body:JSON.stringify({
    sender:{email:env.BREVO_SENDER_EMAIL,name:'PayFence'},to:[{email:r.email}],
    ...(sandbox?{headers:{'X-Sib-Sandbox':'drop'}}:{}),
    subject:'Upcoming subscription renewal',
    textContent:`Your tracked subscription renews on ${r.renewal_date}: ${r.merchant} (${r.currency} ${r.amount}). Open PayFence to review the renewal. PayFence does not block charges. Manage reminders in Settings.`
   }),redirect:'error',signal:AbortSignal.timeout(20000)
  });
  if(response.ok){
   const body=await response.json<{messageId?:string}>().catch(()=>({}));
   // An API acknowledgment is not proof of delivery. Malformed successful
   // responses remain ambiguous rather than falsely recording acceptance.
   if('messageId'in body&&typeof body.messageId==='string'&&body.messageId.trim()&&body.messageId.length<=512){state='sent';providerId=body.messageId;}
  }else if(response.status>=400&&response.status<500&&response.status!==408){state='failed';}
 }catch{/* ambiguous provider response is not retried automatically */}
 const saved=await db.from('reminder_outbox').update({state,provider_id:providerId,updated_at:new Date().toISOString()}).eq('id',id).eq('state','sending');
 if(saved.error)throw Error('Reminder status update failed');
 if(state!=='sent')console.warn({event:'payfence_renewal_review',state});
}
// Log fixed event names, counts and bounded states only. Never log URLs,
 // account IDs, message payloads, provider responses or exceptions.
 export async function runScheduled(env:Env){
  if(!reminderDeliveryConfigured(env)){console.info({event:'payfence_renewal_disabled'});return;}
  try{const enqueued=await scheduleRenewals(env);console.info({event:'payfence_renewal_scheduled',enqueued});}
  catch{console.error({event:'payfence_renewal_schedule_failed'});throw Error('Renewal schedule failed');}
 }
 export async function consumeRenewals(batch:MessageBatch<{id:string}>,env:Env){
  let acknowledged=0,retried=0,invalid=0;
  for(const message of batch.messages){
   try{
    const id=z.uuid().safeParse(message.body?.id);
    if(!id.success){invalid++;throw Error('Invalid reminder message');}
    await processRenewal(env,id.data);message.ack();acknowledged++;
   }catch{message.retry();retried++;}
  }
  const report={event:'payfence_renewal_queue',acknowledged,retried,invalid};
  if(retried)console.warn(report);else console.info(report);
 }
 export default {fetch:app.fetch,scheduled(_event:ScheduledController,env:Env,ctx:ExecutionContext){ctx.waitUntil(runScheduled(env));},queue:consumeRenewals};
