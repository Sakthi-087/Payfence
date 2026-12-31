import {Hono} from 'hono';
import {getCookie,setCookie,deleteCookie} from 'hono/cookie';
import {bodyLimit} from 'hono/body-limit';
import type {Context} from 'hono';
import {z} from 'zod';
import {subscriptionSchema,preferencesSchema,accountExportSchema,defaultPrefs, fingerprint,currencies,isoDate} from '../shared/domain';
import {configured,reminderDeliveryConfigured,renewalDeliveryPaused,validBrevoMode,validOrigin,userClient,adminClient,toRow,fromRow,type Env} from './db';
import type {Session} from '@supabase/supabase-js';
import {emailLink,emailConfirmation,confirmationHeaders,confirmationPage} from './confirmation';
type Bindings={Bindings:Env;Variables:{token:string;userId:string;email:string}};
type C=Context<Bindings>;
const app=new Hono<Bindings>();
const creds=z.object({email:z.email().max(254),password:z.string().min(12).max(128),captchaToken:z.string().max(4096).optional()});
const emailSchema=z.object({email:z.email().max(254),captchaToken:z.string().max(4096).optional()});
const origin=(c:C)=>validOrigin(c.env.APP_ORIGIN,true)?c.env.APP_ORIGIN!:new URL(c.req.url).origin;
const secure=(c:C)=>origin(c).startsWith('https://');
function cookies(c:C,s:Session){const options={httpOnly:true,secure:secure(c),sameSite:'Lax' as const,path:'/api'};setCookie(c,'pf_access',s.access_token,{...options,maxAge:Math.max(60,s.expires_in)});setCookie(c,'pf_refresh',s.refresh_token,{...options,maxAge:30*86400});}
function clear(c:C){const options={path:'/api',secure:secure(c),httpOnly:true,sameSite:'Lax' as const};deleteCookie(c,'pf_access',options);deleteCookie(c,'pf_refresh',options);}
const access=(c:C)=>getCookie(c,'pf_access');
// Supabase Auth verifies challenge tokens with the configured Turnstile secret.
// The Worker also rejects missing tokens whenever its public site key is present.
const missingChallenge=(c:C,token?:string)=>Boolean(c.env.TURNSTILE_SITE_KEY&&!token?.trim());
const json=async<T>(c:C,schema:z.ZodType<T>)=>{const parsed=schema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return null;return parsed.data;};
type ProviderError={status?:number;code?:string};
const temporaryCodes=new Set(['request_timeout','unexpected_failure']);
const rateCodes=new Set(['over_request_rate_limit','over_email_send_rate_limit','over_sms_send_rate_limit']);
const invalidSessionCodes=new Set(['bad_jwt','no_authorization','session_not_found','session_expired','refresh_token_not_found','refresh_token_already_used','user_not_found','user_banned','invalid_credentials','email_not_confirmed']);
const isRateLimited=(error:ProviderError)=>error.status===429||rateCodes.has(error.code||'');
const isTemporary=(error:ProviderError)=>!error.status||error.status===408||error.status>=500||temporaryCodes.has(error.code||'');
const isInvalidSession=(error:ProviderError)=>!isRateLimited(error)&&!isTemporary(error)&&(error.status===401||error.status===403||invalidSessionCodes.has(error.code||''));
function providerUnavailable(c:C,error?:ProviderError){
 return error&&isRateLimited(error)?c.json({error:'Too many requests. Try again later.'},429):c.json({error:'Account service temporarily unavailable. Try again later.'},503);
}
app.use('/api/*',async(c,next)=>{
 c.header('Cache-Control','no-store');c.header('X-Content-Type-Options','nosniff');c.header('Referrer-Policy','no-referrer');
 // An alternate hostname must not receive auth cookies or confirmation links.
 if(validOrigin(c.env.APP_ORIGIN,true)&&new URL(c.req.url).origin!==c.env.APP_ORIGIN)return c.json({error:'Invalid application origin.'},403);
 if(!['GET','HEAD','OPTIONS'].includes(c.req.method)&&c.req.header('Origin')!==origin(c))return c.json({error:'Invalid request origin.'},403);
 await next();
});
app.use('/api/*',bodyLimit({maxSize:256*1024,onError:c=>c.json({error:'Request exceeds 256 KB.'},413)}));
app.get('/api/health',c=>c.json({status:'ok'}));
app.get('/api/config',c=>c.json({configured:configured(c.env),turnstileSiteKey:c.env.TURNSTILE_SITE_KEY||null,emailRemindersConfigured:reminderDeliveryConfigured(c.env)}));
app.use('/api/*',async(c,next)=>{if(!configured(c.env)&&c.req.path!=='/api/auth/logout')return c.json({error:'Connect Supabase before using a real account.'},503);await next();});
app.post('/api/auth/signup',async c=>{
 const x=await json(c,creds);if(!x)return c.json({error:'Use a valid email and password of at least 12 characters.'},400);
 if(missingChallenge(c,x.captchaToken))return c.json({error:'Complete the security check and try again.'},400);
 const {error}=await userClient(c.env).auth.signUp({email:x.email,password:x.password,options:{emailRedirectTo:origin(c),captchaToken:x.captchaToken}});
 if(error&&(isRateLimited(error)||isTemporary(error)))return providerUnavailable(c,error);
 if(error)return c.json({error:'Unable to register. Check your information and try again.'},400);
 return c.json({message:'Check your email to confirm your account.'});
});
app.post('/api/auth/login',async c=>{
 const x=await json(c,creds);if(!x)return c.json({error:'Enter a valid email and password.'},400);
 if(missingChallenge(c,x.captchaToken))return c.json({error:'Complete the security check and try again.'},400);
 const {data,error}=await userClient(c.env).auth.signInWithPassword({email:x.email,password:x.password,options:{captchaToken:x.captchaToken}});
 if(error&&(isRateLimited(error)||isTemporary(error)))return providerUnavailable(c,error);
 if(error||!data.user?.email_confirmed_at)return c.json({error:'Invalid credentials or unconfirmed email.'},401);
 if(!data.session||!data.user.email)return providerUnavailable(c);
 cookies(c,data.session);return c.json({email:data.user.email});
});
app.post('/api/auth/forgot',async c=>{
 const x=await json(c,emailSchema);if(!x)return c.json({error:'Enter a valid email address.'},400);
 if(missingChallenge(c,x.captchaToken))return c.json({error:'Complete the security check and try again.'},400);
 const {error}=await userClient(c.env).auth.resetPasswordForEmail(x.email,{redirectTo:origin(c),captchaToken:x.captchaToken});
 if(error&&(isRateLimited(error)||isTemporary(error)))return providerUnavailable(c,error);
 return c.json({message:'If an account exists, a reset email will arrive shortly.'});
});
app.get('/api/auth/confirm',c=>{
 const link=emailLink.safeParse({token_hash:c.req.query('token_hash'),type:c.req.query('type')});
 if(!link.success)return c.redirect(origin(c)+'/?auth=invalid');
 // GET must never consume a one-time link or establish a browser session.
 // Mail scanners, previews, and cross-origin navigation can all issue GETs.
 return new Response(confirmationPage(link.data),{headers:confirmationHeaders});
});
app.post('/api/auth/confirm',async c=>{
 const contentType=c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase();
 let body:unknown=null;
 if(contentType==='application/x-www-form-urlencoded'){
  const form=new URLSearchParams(await c.req.text());
  if([...form.keys()].length===3&&['token_hash','type','email'].every(key=>form.getAll(key).length===1))body=Object.fromEntries(form);
 }else if(contentType==='application/json')body=await c.req.json().catch(()=>null);
 const x=emailConfirmation.safeParse(body);
 if(!x.success)return c.redirect(origin(c)+'/?auth=invalid',303);
 const {data,error}=await userClient(c.env).auth.verifyOtp({token_hash:x.data.token_hash,type:x.data.type});
 if(error&&(isRateLimited(error)||isTemporary(error)))return c.redirect(origin(c)+'/?auth=unavailable',303);
 if(error||!data.session||!data.user?.email_confirmed_at||!data.user.email)return c.redirect(origin(c)+'/?auth=invalid',303);
 // A valid link for somebody else's account is not permission to replace the
 // browser session. Revoke the newly created, undisclosed session best effort.
 if(data.user.email.toLowerCase()!==x.data.email.toLowerCase()){
  try{const result=await userClient(c.env,data.session.access_token).auth.admin.signOut(data.session.access_token,'local');if(result.error)throw Error();}
  catch{console.warn({event:'payfence_confirmation_revocation_unconfirmed'});}
  return c.redirect(origin(c)+'/?auth=invalid',303);
 }
 cookies(c,data.session);return c.redirect(origin(c)+(x.data.type==='recovery'?'/?auth=recovery':'/?auth=confirmed'),303);
});
app.post('/api/auth/refresh',async c=>{
 const refresh_token=getCookie(c,'pf_refresh');if(!refresh_token)return c.json({error:'Sign in to continue.'},401);
 const {data,error}=await userClient(c.env).auth.refreshSession({refresh_token});
 // Only a definite session rejection can erase cookies. A provider outage is
 // not an expired session, and a client must not mistake it for one.
 if(error&&!isInvalidSession(error))return providerUnavailable(c,error);
 if(error||data.user&&!data.user.email_confirmed_at){clear(c);return c.json({error:'Session expired.'},401);}
 if(!data.session||!data.user?.email)return providerUnavailable(c);
 cookies(c,data.session);return c.json({email:data.user.email});
});
app.post('/api/auth/logout',async c=>{
 const token=access(c),refresh_token=getCookie(c,'pf_refresh');
 let revocationConfirmed=!token&&!refresh_token;
 // Local sign-out must clear the browser even if remote revocation fails.
 // Try a refresh only when the access token is missing or definitely invalid.
 try{
  if(configured(c.env)&&(token||refresh_token)){
   let refreshNeeded=!token;
   if(token){
    const {error}=await userClient(c.env,token).auth.admin.signOut(token,'local');
    revocationConfirmed=!error;refreshNeeded=Boolean(error&&isInvalidSession(error));
   }
   if(refreshNeeded&&refresh_token){
    const {data,error}=await userClient(c.env).auth.refreshSession({refresh_token});
    if(!error&&data.session){
     const {error:signoutError}=await userClient(c.env,data.session.access_token).auth.admin.signOut(data.session.access_token,'local');
     revocationConfirmed=!signoutError;
    }
   }
  }
 }catch{/* browser cookies are still cleared */}
 clear(c);
 if(!revocationConfirmed)console.warn({event:'payfence_logout_revocation_unconfirmed'});
 return c.json({ok:true,revocationConfirmed});
});
app.use('/api/*',async(c,next)=>{
 const token=access(c);if(!token)return c.json({error:'Sign in to continue.'},401);
 const {data,error}=await userClient(c.env).auth.getUser(token);
 if(error&&!isInvalidSession(error))return providerUnavailable(c,error);
 if(error||!data.user?.email_confirmed_at||!data.user.email)return c.json({error:'Session expired or email unverified.'},401);
 // A stale browser tab must never use a different account's cookies to read
 // or modify records. Older API clients without this optional guard still use RLS.
 const expected=c.req.header('X-PayFence-Account');
 if(expected!==undefined&&expected!==encodeURIComponent(data.user.email))return c.json({error:'Your account session changed. Sign in again if needed.',code:'account_changed'},409);
 c.set('token',token);c.set('userId',data.user.id);c.set('email',data.user.email);await next();
});
app.get('/api/session',c=>c.json({email:c.get('email')}));
app.post('/api/auth/password',async c=>{
 const x=await json(c,z.object({password:z.string().min(12).max(128)}));if(!x)return c.json({error:'Password must contain 12–128 characters.'},400);
 const response=await fetch(c.env.SUPABASE_URL+'/auth/v1/user',{method:'PUT',headers:{apikey:c.env.SUPABASE_PUBLISHABLE_KEY!,Authorization:'Bearer '+c.get('token'),'Content-Type':'application/json'},body:JSON.stringify({password:x.password}),redirect:'error',signal:AbortSignal.timeout(15000)});
 if(response.status===429||response.status===408||response.status>=500)return providerUnavailable(c,{status:response.status});
 if(!response.ok)return c.json({error:'Password update failed. Request a fresh recovery link.'},400);
 return c.json({ok:true});
});
app.get('/api/subscriptions',async c=>{
 const {data,error,count}=await userClient(c.env,c.get('token')).from('subscriptions').select('*',{count:'exact'}).order('next_date').limit(1000);
 // Never silently treat a truncated result as a complete total or export.
 if(error||!Array.isArray(data)||typeof count!=='number'||count!==data.length)return c.json({error:'Unable to load all subscriptions.'},503);
 return c.json({items:data.map(fromRow)});
});
app.post('/api/subscriptions',async c=>{const x=await json(c,subscriptionSchema);if(!x)return c.json({error:'Check subscription fields.'},400);const client=userClient(c.env,c.get('token'));const {count,error:countError}=await client.from('subscriptions').select('id',{head:true,count:'exact'});if(countError||typeof count!=='number')return c.json({error:'Unable to check account limit.'},500);if(count>=1000)return c.json({error:'Subscription limit reached.'},409);const {data,error}=await client.from('subscriptions').insert(toRow(x)).select('*').single();if(error?.code==='PF429')return c.json({error:'Subscription limit reached.'},409);if(error)return c.json({error:error.code==='23505'?'This subscription already exists.':'Unable to save subscription.'},error.code==='23505'?409:500);return c.json({item:fromRow(data)},201);});
app.post('/api/import',async c=>{const x=await json(c,z.object({items:z.array(subscriptionSchema).min(1).max(200)}));if(!x)return c.json({error:'Import 1–200 valid subscriptions.'},400);const client=userClient(c.env,c.get('token'));const {data:current,error:e,count}=await client.from('subscriptions').select('*',{count:'exact'}).limit(1000);if(e||!Array.isArray(current)||count!==current.length)return c.json({error:'Unable to check existing entries.'},500);const keys=new Set(current.map(r=>fingerprint(fromRow(r))));const unique=x.items.filter(s=>{const key=fingerprint(s);if(keys.has(key))return false;keys.add(key);return true;});if(current.length+unique.length>1000)return c.json({error:'Subscription limit reached.'},409);if(!unique.length)return c.json({count:0});const {data,error}=await client.from('subscriptions').upsert(unique.map(toRow),{onConflict:'user_id,normalized_name,amount,currency,cycle,next_date',ignoreDuplicates:true}).select('id');if(error?.code==='PF429')return c.json({error:'Subscription limit reached.'},409);if(error)return c.json({error:'Unable to import subscriptions.'},500);return c.json({count:data.length},201);});
app.put('/api/subscriptions/:id',async c=>{const id=z.uuid().safeParse(c.req.param('id'));const x=await json(c,subscriptionSchema);if(!id.success||!x)return c.json({error:'Invalid subscription.'},400);const {data,error}=await userClient(c.env,c.get('token')).from('subscriptions').update(toRow(x)).eq('id',id.data).select('*').maybeSingle();if(error)return c.json({error:'Unable to update subscription.'},400);if(!data)return c.json({error:'Subscription not found.'},404);return c.json({item:fromRow(data)});});
app.delete('/api/subscriptions/:id',async c=>{const id=z.uuid().safeParse(c.req.param('id'));if(!id.success)return c.json({error:'Invalid subscription.'},400);const {data,error}=await userClient(c.env,c.get('token')).from('subscriptions').delete().eq('id',id.data).select('id').maybeSingle();if(error)return c.json({error:'Unable to delete subscription.'},500);if(!data)return c.json({error:'Subscription not found.'},404);return c.json({ok:true});});
app.get('/api/preferences',async c=>{const {data,error}=await userClient(c.env,c.get('token')).from('preferences').select('*').maybeSingle();if(error)return c.json({error:'Unable to load preferences.'},500);return c.json(data?{emailReminders:data.email_reminders,leadDays:data.lead_days}:defaultPrefs);});
app.put('/api/preferences',async c=>{const x=await json(c,preferencesSchema);if(!x)return c.json({error:'Invalid reminder preferences.'},400);if(x.emailReminders&&!reminderDeliveryConfigured(c.env))return c.json({error:'Email delivery is not configured yet.'},503);const {error}=await userClient(c.env,c.get('token')).from('preferences').upsert({user_id:c.get('userId'),email_reminders:x.emailReminders,lead_days:x.leadDays});if(error)return c.json({error:'Unable to save preferences.'},500);return c.json(x);});
app.get('/api/account/export',async c=>{
 const client=userClient(c.env,c.get('token'));
 const [subscriptions,preferences]=await Promise.all([
  client.from('subscriptions').select('*',{count:'exact'}).eq('user_id',c.get('userId')).order('next_date').order('id').limit(1000),
  client.from('preferences').select('email_reminders,lead_days').eq('user_id',c.get('userId')).maybeSingle()
 ]);
 if(subscriptions.error||preferences.error||!Array.isArray(subscriptions.data)||subscriptions.count!==subscriptions.data.length)return c.json({error:'Unable to prepare account export. Try again later.'},503);
 const result=accountExportSchema.safeParse({formatVersion:1,exportedAt:new Date().toISOString(),account:{email:c.get('email')},subscriptions:subscriptions.data.map(fromRow),preferences:preferences.data?{emailReminders:preferences.data.email_reminders,leadDays:preferences.data.lead_days}:defaultPrefs});
 if(!result.success)return c.json({error:'Unable to prepare account export. Try again later.'},503);
 return c.json(result.data);
});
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
 const rows=z.array(z.object({id:z.uuid()})).max(500).safeParse(data);
 if(error||!rows.success)throw Error('Renewal enqueue failed');
 for(let i=0;i<rows.data.length;i+=100)await env.RENEWALS.sendBatch(rows.data.slice(i,i+100).map(row=>({body:{id:row.id}})));
 return rows.data.length;
}
export async function processRenewal(env:Env,id:string){
 // An intentional pause never claims or sends a pending reminder.
 if(renewalDeliveryPaused(env))return;
 if(!configured(env)||!env.BREVO_API_KEY||!env.BREVO_SENDER_EMAIL||!validBrevoMode(env))throw Error('Brevo is not configured');
 const db=adminClient(env);
 const {data,error}=await db.rpc('claim_renewal',{p_id:id});
 if(error)throw Error('Claim failed');
 const rows=z.array(z.object({id:z.uuid(),email:z.email().max(254),merchant:z.string().trim().min(1).max(100),amount:z.coerce.number().positive().max(1e8),currency:z.enum(currencies),renewal_date:isoDate})).max(1).safeParse(data);
 // Never send email from a malformed or mismatched provider record. A claimed
 // row may remain sending; the scheduled job will surface it as uncertain.
 if(!rows.success||rows.data.length&&rows.data[0].id!==id)throw Error('Invalid renewal claim');
 const r=rows.data[0];if(!r)return;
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
type ScheduleState='success'|'disabled'|'paused'|'failed';
function hostedScheduler(env:Env){
 const origin=env.APP_ORIGIN||'';
 return origin==='https://payfence.in'||/^https:\/\/payfence-staging\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(origin);
}
async function recordSchedule(env:Env,scheduledTime:number|undefined,state:ScheduleState,published:number|null){
 // The local smoke-test origins and synthetic events without a timestamp
 // do not write hosted telemetry. Never use a deployed origin for local tests.
 if(scheduledTime===undefined||!hostedScheduler(env))return;
 try{
  if(!Number.isSafeInteger(scheduledTime)||scheduledTime<=0)throw Error();
  const {data,error}=await adminClient(env).rpc('record_renewal_schedule',{
   p_scheduled_at:new Date(scheduledTime).toISOString(),p_state:state,p_published:published
  });
  if(error||typeof data!=='boolean')throw Error();
 }catch{
  console.error({event:'payfence_renewal_heartbeat_failed'});
  throw Error('Renewal heartbeat failed');
 }
}
export async function runScheduled(env:Env,scheduledTime?:number){
 if(renewalDeliveryPaused(env)){
  console.info({event:'payfence_renewal_paused'});
  await recordSchedule(env,scheduledTime,'paused',null);return;
 }
 if(!reminderDeliveryConfigured(env)){
  console.info({event:'payfence_renewal_disabled'});
  await recordSchedule(env,scheduledTime,'disabled',null);return;
 }
 let enqueued:number;
 try{enqueued=await scheduleRenewals(env);}
 catch{
  console.error({event:'payfence_renewal_schedule_failed'});
  // If the database/provider itself is down, a missed heartbeat and this
  // fixed failure event both remain observable. Preserve the original failure.
  try{await recordSchedule(env,scheduledTime,'failed',null);}catch{/* logged separately */}
  throw Error('Renewal schedule failed');
 }
 console.info({event:'payfence_renewal_scheduled',enqueued});
 await recordSchedule(env,scheduledTime,'success',enqueued);
}
export async function consumeRenewals(batch:MessageBatch<{id:string}>,env:Env){
 let acknowledged=0,retried=0,invalid=0,deferred=0;
 const paused=renewalDeliveryPaused(env);
 for(const message of batch.messages){
  try{
   const id=z.uuid().safeParse(message.body?.id);
   if(!id.success){invalid++;throw Error('Invalid reminder message');}
   // The durable database outbox is authoritative. During an intentional
   // pause, acknowledge valid queue notifications but leave rows untouched.
   // The next enabled scheduler re-enqueues eligible pending rows.
   if(paused){message.ack();deferred++;continue;}
   await processRenewal(env,id.data);message.ack();acknowledged++;
  }catch{message.retry();retried++;}
 }
 if(paused){console.warn({event:'payfence_renewal_queue_paused',deferred,retried,invalid});return;}
 const report={event:'payfence_renewal_queue',acknowledged,retried,invalid};
 if(retried)console.warn(report);else console.info(report);
}
export default {fetch:app.fetch,scheduled(event:ScheduledController,env:Env,ctx:ExecutionContext){ctx.waitUntil(runScheduled(env,event.scheduledTime));},queue:consumeRenewals};
