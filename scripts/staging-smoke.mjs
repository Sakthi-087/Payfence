// Explicit, destructive-only-to-new-fixtures integration check for a dedicated
// Supabase staging project. Never run against production. No email is sent.
import {randomBytes, randomUUID} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';

function stagingConfig(){
  const {SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY, PAYFENCE_STAGING_REF, PAYFENCE_RUN_STAGING_SMOKE}=process.env;
  if(PAYFENCE_RUN_STAGING_SMOKE !== 'YES'||!PAYFENCE_STAGING_REF)throw Error('Explicit staging opt-in required: PAYFENCE_RUN_STAGING_SMOKE=YES and PAYFENCE_STAGING_REF=<dedicated project ref>.');
  if(!/^[a-z0-9]{20}$/.test(PAYFENCE_STAGING_REF)||SUPABASE_URL!==`https://${PAYFENCE_STAGING_REF}.supabase.co`)throw Error('SUPABASE_URL must exactly match the dedicated staging project reference.');
  if(!SUPABASE_PUBLISHABLE_KEY||!SUPABASE_SERVICE_ROLE_KEY||SUPABASE_PUBLISHABLE_KEY===SUPABASE_SERVICE_ROLE_KEY)throw Error('Distinct staging publishable and server-only keys are required.');
  // Never load Brevo, real domain, Turnstile, production Worker or queue settings.
  return {SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,SUPABASE_SERVICE_ROLE_KEY,APP_ORIGIN:'https://payfence-smoke.test'};
}

const safeError=(error)=>error instanceof Error&&error.message.startsWith('CHECK:')?error.message:'Unexpected check failure (provider details hidden).';
const check=(condition,name)=>{if(!condition)throw new Error('CHECK: '+name);console.log('PASS '+name);};
const noError=(result,name)=>{check(!result.error,name);return result.data;};
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};

async function main(){
  let env;
  try{env=stagingConfig();}catch(e){console.error(e.message);process.exitCode=1;return;}
  // Loaded only after the staging safety check; uses the exact built Worker.
  const {default:worker}=await import('../dist/payfence/index.js');
  const admin=createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,opts);
  const anonymous=createClient(env.SUPABASE_URL,env.SUPABASE_PUBLISHABLE_KEY,opts);
  const ids=[];
  const id=randomUUID().replaceAll('-','');
  const password='Pf!'+randomBytes(24).toString('base64url');
  const accounts=['a','b'].map(label=>({email:`payfence-smoke-${label}-${id}@example.com`,password}));
  const testEntry={name:'Synthetic subscription '+id,amount:199,currency:'INR',cycle:'monthly',category:'Software',nextDate:'2099-01-15',status:'active',review:false,notes:'Synthetic staging fixture'};
  const request=async(session,path,method='GET',body)=>{
    const headers=new Headers({Origin:env.APP_ORIGIN});
    if(session.size)headers.set('Cookie',[...session].map(([k,v])=>k+'='+v).join('; '));
    if(body!==undefined)headers.set('Content-Type','application/json');
    const result=await worker.fetch(new Request(env.APP_ORIGIN+'/api/'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env,{});
    for(const raw of result.headers.getSetCookie()){
      const pair=raw.split(';',1)[0];
      const i=pair.indexOf('=');
      const key=pair.slice(0,i),value=pair.slice(i+1);
      if(!value||/max-age=0(?:;|$)/i.test(raw))session.delete(key);
      else session.set(key,value);
    }
    return result;
  };
  const expectStatus=async(session,path,method,body,status,label)=>{
    const r=await request(session,path,method,body);
    check(r.status===status,label+' (HTTP '+status+')');
    return r;
  };
  const getAuthClient=async(session)=>{
    const token=session.get('pf_access');
    check(!!token,'Access cookie issued');
    return createClient(env.SUPABASE_URL,env.SUPABASE_PUBLISHABLE_KEY,{...opts,global:{headers:{Authorization:'Bearer '+decodeURIComponent(token)}}});
  };
  try{
    // First check migration exists with the privileged client; no test users are
    // created if the target database has not been initialized.
    const tables=await Promise.all(['subscriptions','preferences','reminder_outbox'].map(t=>admin.from(t).select('*',{head:true,count:'exact'})));
    check(tables.every(t=>!t.error&&t.count===0),'Dedicated staging schema is present and empty');
    const existingUsers=await admin.auth.admin.listUsers({page:1,perPage:1});
    check(!existingUsers.error&&existingUsers.data.users.length===0,'Dedicated staging project has no existing authentication users');
    const sessions=accounts.map(()=>new Map());
    for(let i=0;i<accounts.length;i++){
      // Admin link generation does not send mail. Exercise the real token-hash
      // confirmation endpoint without disabling CAPTCHA or using a real inbox.
      const result=await admin.auth.admin.generateLink({type:'signup',email:accounts[i].email,password});
      if(result.data?.user?.id)ids.push(result.data.user.id);
      const link=noError(result,'Generated disposable signup link');
      check(!!link.properties?.hashed_token,'Token hash available');
      const preview=await request(sessions[i],'auth/confirm?'+new URLSearchParams({type:'email',token_hash:link.properties.hashed_token}));
      check(preview.status===200&&preview.headers.getSetCookie().length===0,'Opening signup link does not establish a session');
      const confirmation=await request(sessions[i],'auth/confirm','POST',{type:'email',token_hash:link.properties.hashed_token,email:accounts[i].email});
      check(confirmation.status===303&&confirmation.headers.get('location')===env.APP_ORIGIN+'/?auth=confirmed','Confirmed account via real Worker');
      const setCookies=confirmation.headers.getSetCookie();
      check(setCookies.length>=2&&setCookies.every(v=>/HttpOnly/i.test(v)&&/Secure/i.test(v)&&/SameSite=Lax/i.test(v)),'HttpOnly, Secure and SameSite cookies');
      const r=await expectStatus(sessions[i],'session','GET',undefined,200,'Session authenticated');
      check((await r.json()).email===accounts[i].email,'Session belongs to expected disposable account');
      check(r.headers.get('cache-control')==='no-store','Authenticated responses prohibit caching');
    }
    const [a,b]=sessions;
    const item=(await (await expectStatus(a,'subscriptions','POST',testEntry,201,'Account A creates subscription')).json()).item;
    check(!!item?.id,'Subscription ID issued');
    const listA=await (await expectStatus(a,'subscriptions','GET',undefined,200,'Account A lists own subscriptions')).json();
    check(listA.items.length===1&&listA.items[0].id===item.id,'Account A owns fixture');
    const listB=await (await expectStatus(b,'subscriptions','GET',undefined,200,'Account B lists subscriptions')).json();
    check(listB.items.length===0,'Account B cannot list account A data');
    await expectStatus(b,'subscriptions/'+item.id,'PUT',{...testEntry,amount:1},404,'Account B cannot modify account A');
    await expectStatus(b,'subscriptions/'+item.id,'DELETE',undefined,404,'Account B cannot delete account A');
    await expectStatus(new Map(),'subscriptions','GET',undefined,401,'Anonymous Worker read denied');
    const directB=await getAuthClient(b);
    const directA=await getAuthClient(a);
    const owned=await directA.from('subscriptions').select('id').eq('id',item.id);
    check(!owned.error&&owned.data.length===1&&owned.data[0].id===item.id,'Direct PostgREST A can read owned record');
    const ownB=await directB.from('subscriptions').select('id');
    check(!ownB.error&&ownB.data.length===0,'Direct PostgREST B has a valid authenticated session');
    
    const denial=(r)=>!!r.error||Array.isArray(r.data)&&r.data.length===0;
    check(denial(await directB.from('subscriptions').select('id').eq('id',item.id)),'Direct PostgREST B read denied by RLS');
    check(denial(await directB.from('subscriptions').update({amount:1}).eq('id',item.id).select('id')),'Direct PostgREST B update denied by RLS');
    check(denial(await directB.from('subscriptions').delete().eq('id',item.id).select('id')),'Direct PostgREST B delete denied by RLS');
    check(denial(await anonymous.from('subscriptions').select('id')),'Anonymous PostgREST access denied');
    check(!!(await directB.from('reminder_outbox').select('id')).error,'Authenticated outbox read forbidden');
    check(!!(await directB.rpc('claim_renewal',{p_id:randomUUID()})).error,'Authenticated reminder claim forbidden');
    check(!!(await directB.rpc('enqueue_renewals')).error,'Authenticated renewal enqueue forbidden');
    await expectStatus(a,'preferences','PUT',{emailReminders:false,leadDays:7},200,'Account A updates preferences');
    const pB=await (await expectStatus(b,'preferences','GET',undefined,200,'Account B reads preferences')).json();
    check(pB.leadDays===3&&!pB.emailReminders,'Preferences isolated by owner');
    await expectStatus(a,'preferences','PUT',{emailReminders:true,leadDays:7},503,'Email reminders fail closed when delivery unavailable');
    // Verify refresh via Worker, then replay an invalid token path without
    // printing cookies or tokens.
    a.delete('pf_access');
    await expectStatus(a,'session','GET',undefined,401,'Missing access cookie rejected');
    await expectStatus(a,'auth/refresh','POST',undefined,200,'Refresh route rotates session');
    await expectStatus(a,'session','GET',undefined,200,'Refreshed session works');
    const count=(await (await expectStatus(a,'import','POST',{items:[testEntry]},200,'Duplicate import skipped without extra row')).json()).count;
    check(count===0,'Duplicate import is idempotent');
    await expectStatus(a,'subscriptions/'+item.id,'PUT',{...testEntry,amount:299},200,'Owner can edit');
    await expectStatus(a,'subscriptions/'+item.id,'DELETE',undefined,200,'Owner can delete');
    // Recover account A using a generated token, avoiding real email.
    const recovery=noError(await admin.auth.admin.generateLink({type:'recovery',email:accounts[0].email}),'Generated disposable recovery link');
    const recovering=new Map();
    const preview=await request(recovering,'auth/confirm?'+new URLSearchParams({type:'recovery',token_hash:recovery.properties.hashed_token}));
    check(preview.status===200&&preview.headers.getSetCookie().length===0,'Opening recovery link does not establish a session');
    const confirmation=await request(recovering,'auth/confirm','POST',{type:'recovery',token_hash:recovery.properties.hashed_token,email:accounts[0].email});
    check(confirmation.status===303&&confirmation.headers.get('location')===env.APP_ORIGIN+'/?auth=recovery','Recovery confirmation redirects correctly');
    await expectStatus(recovering,'auth/password','POST',{password:'Pf!'+randomBytes(24).toString('base64url')},200,'Recovery can change password');
    await expectStatus(recovering,'auth/logout','POST',undefined,200,'Sign out');
    check(!recovering.has('pf_access')&&!recovering.has('pf_refresh'),'Logout clears cookies');
    await expectStatus(recovering,'session','GET',undefined,401,'Signed-out session denied');
    // Opt-in extended direct-API check; uses only the already disposable B account.
    if(process.argv.includes('--quota-race')){
      const row={name:'Quota fixture',amount:1,currency:'INR',cycle:'monthly',category:'Other',next_date:'2099-01-15'};
      check((await directB.from('subscriptions').select('id',{head:true,count:'exact'})).count===0,'Quota account starts empty');
      const rows=Array.from({length:999},(_,i)=>({...row,name:'Quota fixture '+i}));
      for(let i=0;i<rows.length;i+=200){
        noError(await directB.from('subscriptions').insert(rows.slice(i,i+200)),'Seed isolated fictional quota fixtures');
      }
      const results=await Promise.allSettled(['A','B'].map(label=>directB.from('subscriptions').insert({...row,name:'Race '+label}).select('id')));
      check(results.every(r=>r.status==='fulfilled'),'Both competing writes completed');
      const writes=results.map(r=>r.value);
      check(writes.filter(r=>!r.error&&r.data?.length===1).length===1&&writes.filter(r=>r.error?.code==='PF429').length===1,'Exactly one competing direct API write wins the final slot');
      const full=await directB.from('subscriptions').select('quota_slot',{count:'exact'}).limit(1000);
      check(!full.error&&full.count===1000&&new Set(full.data.map(r=>r.quota_slot)).size===1000,'Exactly 1,000 distinct slots remain');
      const duplicate=await directB.from('subscriptions').upsert(rows[0],{onConflict:'user_id,normalized_name,amount,currency,cycle,next_date',ignoreDuplicates:true}).select('id');
      check(!duplicate.error&&duplicate.data.length===0,'Duplicate direct import is idempotent at capacity');
      const rejected=await directB.from('subscriptions').insert({...row,name:'Managed slot',quota_slot:1001});
      check(rejected.error?.code==='42501','Managed quota slot cannot be supplied through direct API');
      await expectStatus(b,'subscriptions','POST',{...testEntry,name:'Worker overflow'},409,'Worker denies creation at capacity');
      // Existing finally block deletes only this run's synthetic users and cascades fixtures.
    }
    // Test database-cascade deletion in cleanup rather than disable CAPTCHA
    // to call the password-confirmed account deletion endpoint.
    console.log('Staging data isolation and token lifecycle checks passed. No emails sent.');
  }catch(error){
    console.error(safeError(error));process.exitCode=1;
  }finally{
    for(const userId of ids){
      try{
        const removed=await admin.auth.admin.deleteUser(userId);
        if(removed.error)throw Error();
        const rows=await admin.from('preferences').select('user_id',{count:'exact',head:true}).eq('user_id',userId);
        if(rows.error||rows.count!==0)throw Error();
        const subs=await admin.from('subscriptions').select('id',{count:'exact',head:true}).eq('user_id',userId);
        if(subs.error||subs.count!==0)throw Error();
        console.log('PASS disposable account and dependent records removed');
      }catch{
        console.error('Fixture cleanup failed. Remove the payfence-smoke accounts from the staging project before retrying.');
        process.exitCode=1;
      }
    }
  }
}
await main().catch(()=>{console.error('Unable to initialize staging smoke test. Check build and local staging configuration.');process.exitCode=1;});
