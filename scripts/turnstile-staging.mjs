// Real CAPTCHA checks require a human's normal browser, NOT browser automation.
// Only run against the protected, dedicated EMPTY staging project.
// No email sends or real financial data; no passwords, tokens or secrets printed.
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {createClient} from '@supabase/supabase-js';
import {selectSecrets,verifyAccess} from './configure-staging.mjs';
import {hostedTarget,assertEmptyProject,acquireAccessToken} from './hosted-smoke.mjs';

const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const verify=(ok,label)=>{if(!ok)throw Error('CHECK: '+label);console.log('PASS '+label);};
export function turnstileTarget(args){
 if(args.length!==3||args[0]!=='--confirm-turnstile-staging')throw Error('Usage: npm run test:turnstile-staging -- --confirm-turnstile-staging STAGING_WORKER_ORIGIN STAGING_PROJECT_REF');
 return hostedTarget(['--confirm-hosted-staging',...args.slice(1)]);
}
export function realSiteKey(key){
 return typeof key==='string'&&/^[A-Za-z0-9_-]{20,128}$/.test(key)&&!/^[123]x0{10,}/.test(key);
}
export function validateTurnstileConfig(config){
 if(config?.configured!==true||!realSiteKey(config.turnstileSiteKey)||config.emailRemindersConfigured!==false)throw Error('CHECK: Expected the updated protected staging build, a real Turnstile site key and email delivery disabled. No fixtures created.');
}
export function isCaptchaDenial(result){
 return result?.error?.code==='captcha_failed'&&!result?.data?.session;
}
export async function protectedRequest(origin,accessToken,path,method='GET',body,fetcher=fetch){
 const r=await fetcher(origin+'/api/'+path,{method,headers:{'cf-access-token':accessToken,Origin:origin,...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body!==undefined?JSON.stringify(body):undefined,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(30000)});
 return r;
}
export function rejectedWithoutSession(response,status){
 return response.status===status&&!response.headers.getSetCookie().some(c=>/^(pf_access|pf_refresh)=/i.test(c));
}
function ask(message,{hidden=false,timeout=600000}={}){
 if(!process.stdin.isTTY)return Promise.reject(Error('CHECK: Run interactively in your local CMD; the test requires a human browser.'));
 const controller=new AbortController();
 // The readline terminal handles line editing, but never echoes password input.
 const output=hidden?new Writable({write(_chunk,_encoding,done){done();}}):process.stdout;
 const rl=createInterface({input:process.stdin,output,terminal:true});
 rl.on('SIGINT',()=>controller.abort());
 if(hidden)process.stdout.write(message);
 return rl.question(hidden?'':message,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(timeout)])})
  .finally(()=>{rl.close();if(hidden)console.log();});
}
async function verifyManualFixture(admin,id,name){
 const {data,error}=await admin.from('subscriptions').select('id,name,amount,currency').eq('user_id',id);
 verify(!error&&data?.length===1&&data[0].name===name&&Number(data[0].amount)===1&&data[0].currency==='INR','Human Turnstile sign-in created the expected fictional subscription');
}
async function cleanup(admin,id,email){
 if(!id){
  const users=await admin.auth.admin.listUsers({page:1,perPage:100});
  if(users.error)throw Error();
  id=users.data.users.find(u=>u.email===email)?.id;
 }
 if(id){
  const result=await admin.auth.admin.deleteUser(id);
  if(result.error&&result.error.status!==404&&result.error.code!=='user_not_found')throw Error();
  const tables=await Promise.all(['subscriptions','preferences','reminder_outbox'].map(t=>admin.from(t).select('*',{count:'exact',head:true}).eq('user_id',id)));
  if(!tables.every(t=>!t.error&&t.count===0))throw Error();
 }
 await assertEmptyProject(admin);
 console.log('PASS Disposable account and dependent rows removed; staging returned to empty');
}
async function main(){
 const target=turnstileTarget(process.argv.slice(2));
 if(!process.stdin.isTTY)throw Error('CHECK: Run interactively in your local CMD.');
 const local=parseEnv(readFileSync(new URL('../.dev.vars',import.meta.url),'utf8'));
 const env=selectSecrets(local,target);
 await verifyAccess(target.origin);
 console.log('PASS Anonymous requests are still protected by Cloudflare Access');
 const admin=createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,options);
 await assertEmptyProject(admin);
 console.log('PASS Dedicated staging is empty');
 const cfToken=acquireAccessToken(target.origin);
 const response=await protectedRequest(target.origin,cfToken,'config');
 verify(response.status===200,'Authorized staged API is reachable');
 validateTurnstileConfig(await response.json());
 console.log('PASS Updated staging has real Turnstile site key and email delivery disabled');
 const password=await ask('Choose a NEW disposable test password (12-128 characters, hidden; do not reuse a real password): ',{hidden:true});
 if(password.length<12||password.length>128)throw Error('CHECK: Test password must contain 12–128 characters. No fixtures created.');
 await assertEmptyProject(admin);
 const marker=randomUUID().replaceAll('-','');
 const email='payfence-captcha-'+marker+'@example.com';
 const fixture='Turnstile test '+marker.slice(0,8);
 let id,attempted=false,phase='creating disposable account';
 try{
  attempted=true;
  const created=await admin.auth.admin.createUser({email,password,email_confirm:true});
  id=created.data?.user?.id;
  verify(!created.error&&!!id,'Created a confirmed synthetic account without sending email');
  const publicClient=createClient(env.SUPABASE_URL,env.SUPABASE_PUBLISHABLE_KEY,options);
  const invalid='invalid-staging-challenge-'+randomBytes(24).toString('hex');
  phase='checking direct provider CAPTCHA enforcement';
  for(const [label,token] of [['missing',undefined],['invalid',invalid]]){
   const result=await publicClient.auth.signInWithPassword({email,password,...(token?{options:{captchaToken:token}}:{})});
   if(result.data?.session)await publicClient.auth.signOut({scope:'local'}).catch(()=>{});
   verify(isCaptchaDenial(result),'Supabase Auth rejects '+label+' CAPTCHA with otherwise valid credentials');
  }
  phase='checking Worker CAPTCHA enforcement';
  const missing=await protectedRequest(target.origin,cfToken,'auth/login','POST',{email,password});
  verify(rejectedWithoutSession(missing,400),'Worker denies missing CAPTCHA without issuing session cookies');
  const fake=await protectedRequest(target.origin,cfToken,'auth/login','POST',{email,password,captchaToken:invalid});
  verify(rejectedWithoutSession(fake,401),'Worker denies invalid CAPTCHA without issuing session cookies');
  phase='human challenge sign-in';
  console.log('\nOpen '+target.origin+' in your regular Chrome or Edge browser, not an automated browser.');
  console.log('Sign into Cloudflare Access if prompted. Use this temporary PayFence account: '+email);
  console.log('Use the disposable password you just typed, complete the real security check, and sign in.');
  console.log('Add exactly one fictional subscription: name "'+fixture+'", amount 1, currency INR. Leave other fields at their defaults.');
  await ask('After you have saved it, return here and press ENTER (within 10 minutes): ');
  await verifyManualFixture(admin,id,fixture);
  phase='human challenge account deletion';
  console.log('\nIn PayFence, open Settings > Delete account. Complete the new security challenge, enter the disposable password, and confirm deletion.');
  await ask('After returning to the sign-in page, press ENTER (within 10 minutes): ');
  const deleted=await admin.auth.admin.getUserById(id);
  verify(!deleted.data?.user&&(deleted.error?.status===404||deleted.error?.code==='user_not_found'),'Human challenge and password-confirmed account deletion succeeded');
  await verifyAccess(target.origin);
  console.log('PASS Cloudflare Access remains enabled');
  console.log('Hosted Turnstile checks passed. No real email or payment data used.');
 }catch(e){
  console.error(e?.message?.startsWith('CHECK:')?e.message:'Turnstile check stopped at '+phase+'. Details hidden to protect credentials.');
  process.exitCode=1;
 }finally{
  if(attempted)try{await cleanup(admin,id,email);}
  catch{console.error('Cleanup needs attention: review only the disposable account created by this run ('+email+') in the dedicated staging project.');process.exitCode=1;}
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch(e){console.error(e?.message?.startsWith('Usage:')||e?.message?.startsWith('CHECK:')?e.message:'Turnstile staging initialization failed. Check the target, local staging credentials, login and network. No fixtures created.');process.exitCode=1;}
}
