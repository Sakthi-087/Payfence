// Manual opt-in, dedicated EMPTY staging only. cloudflared authenticates
// in the normal browser; the test uses disposable Supabase accounts.
// No emails sent, no Access tokens exported by the test, no credentials printed.
import {randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {parseEnv} from 'node:util';
import {createClient} from '@supabase/supabase-js';
import {chromium,expect as baseExpect} from '@playwright/test';
import {selectSecrets,verifyAccess} from './configure-staging.mjs';

const expect=baseExpect.configure({timeout:30000});
export function hostedTarget(args){
  const [opt,origin,ref,...rest]=args;
  if(opt!=='--confirm-hosted-staging'||rest.length||!/^https:\/\/payfence-staging\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(origin||'')||!/^[a-z0-9]{20}$/.test(ref||''))throw Error('Usage: npm run test:hosted-staging -- --confirm-hosted-staging https://payfence-staging.YOUR-SUBDOMAIN.workers.dev STAGING_PROJECT_REF');
  return {origin,ref};
}
// Cloudflare documents this interactive CLI flow for agents. The app-specific
// token is captured in memory; never echo CLI stdout or stderr.
export function extractAccessToken(output,now=Date.now()){
  const lines=String(output||'').split(/\r?\n/).map(x=>x.trim()).filter(x=>x.length<=16384&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x));
  if(lines.length!==1)throw Error('CHECK: cloudflared did not return exactly one application token.');
  try{
    const claim=JSON.parse(Buffer.from(lines[0].split('.')[1],'base64url').toString('utf8'));
    const issuer=new URL(claim.iss);
    if(issuer.protocol!=='https:'||!issuer.hostname.endsWith('.cloudflareaccess.com')||!Number.isFinite(claim.exp)||claim.exp*1000<=now||!claim.aud)throw Error();
  }catch{throw Error('CHECK: cloudflared returned an expired or unexpected Access token.');}
  return lines[0];
}
export function acquireAccessToken(origin,run=spawnSync){
  console.log('Cloudflare will open your normal browser when authentication is needed. Complete sign-in there; the test will continue automatically.');
  const r=run('cloudflared',['access','login',origin],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:240000});
  if(r.error?.code==='ENOENT')throw Error('CHECK: cloudflared is missing. Install it with winget install --id Cloudflare.cloudflared --exact, open a new CMD and retry.');
  if(r.error||r.status!==0)throw Error('CHECK: Cloudflare CLI authentication did not complete. Verify the normal browser sign-in and retry. No token was printed.');
  return extractAccessToken(r.stdout);
}
export async function verifyCliAccess(origin,token,fetcher=fetch){
  let r;
  try{r=await fetcher(origin+'/api/config',{headers:{'cf-access-token':token},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});}
  catch{throw Error('CHECK: Could not verify the authenticated CLI session.');}
  if(r.status!==200)throw Error('CHECK: The CLI token is not accepted by the staging API (HTTP '+r.status+').');
  const cfg=await r.json().catch(()=>null);
  if(cfg?.configured!==true||cfg.turnstileSiteKey)throw Error('CHECK: Expected connected staging with Turnstile intentionally deferred.');
}
// Only static asset names and numeric layout measurements are reported.
// Never serialize page HTML, text, inputs, cookies, headers, URLs or tokens.
export function layoutMeasurements(){
  const root=document.documentElement, viewport=root.clientWidth;
  const round=n=>Math.round(n*10)/10;
  const size=el=>{
    const r=el.getBoundingClientRect();
    return {left:round(r.left),right:round(r.right),width:round(r.width),client:el.clientWidth,scroll:el.scrollWidth};
  };
  const asset=value=>{
    try{
      const url=new URL(value,location.origin);
      return url.origin===location.origin&&/^\/assets\/[a-zA-Z0-9_-]+\.(css|js)$/.test(url.pathname)?url.pathname.split('/').pop():null;
    }catch{return null;}
  };
  const assets=[...document.querySelectorAll('script[type="module"][src],link[rel="stylesheet"][href]')].map(el=>asset(el.getAttribute('src')||el.getAttribute('href'))).filter(Boolean);
  const sheets=[...document.styleSheets].map(sheet=>asset(sheet.href)).filter(Boolean);
  const account=[...document.querySelectorAll('main h2')].find(el=>el.textContent==='Account and data')?.nextElementSibling;
  const accountStyle=account?{classPresent:account.classList.contains('account-identity'),wrap:getComputedStyle(account).overflowWrap,wordBreak:getComputedStyle(account).wordBreak,...size(account)}:null;
  const known=['workspace','sidebar','main','topbar','workspace-actions','card','field','account-identity','mobile-nav-label','toast','app-dialog','subscription-row'];
  const offenders=[...document.querySelectorAll('body *')].flatMap(el=>{
    const r=el.getBoundingClientRect();
    if(r.width<=0||r.height<=0)return [];
    const spill=Math.max(r.right-viewport,-r.left,el.scrollWidth-el.clientWidth);
    if(spill<=1)return [];
    const label=[el,...(el.parentElement?[el.parentElement]:[])].map(node=>node.tagName.toLowerCase()+known.filter(k=>node.classList.contains(k)).map(k=>'.'+k).join('')).reverse().join(' > ');
    return [{label,spill:round(spill),...size(el)}];
  }).sort((a,b)=>b.spill-a.spill).slice(0,12);
  return {inner:innerWidth,client:viewport,scroll:root.scrollWidth,body:document.body.scrollWidth,scrollX:round(scrollX),dpr:devicePixelRatio,assets,sheets,accountStyle,offenders};
}
export function localBuildAssets(html){
  // The local build is optional and might be older than the deployed version.
  // Use it as a diagnostic comparison, never as proof of the active deployment.
  return [...new Set([...html.matchAll(/(?:src|href)=["']\/assets\/([a-zA-Z0-9_-]+\.(?:css|js))["']/g)].map(m=>m[1]))];
}
const verify=(ok,label)=>{if(!ok)throw Error('CHECK: '+label);console.log('PASS '+label);};
const secretPassword=()=>'Pf!'+randomBytes(24).toString('base64url');
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
export async function assertEmptyProject(admin){
  const tables=await Promise.all(['subscriptions','preferences','reminder_outbox'].map(t=>admin.from(t).select('*',{count:'exact',head:true})));
  const users=await admin.auth.admin.listUsers({page:1,perPage:1});
  if(!tables.every(t=>!t.error&&t.count===0)||users.error||users.data?.users?.length!==0)throw Error('CHECK: Dedicated staging project must be empty; no fixtures created.');
}
async function main(){
  const target=hostedTarget(process.argv.slice(2));
  const local=parseEnv(readFileSync(new URL('../.dev.vars',import.meta.url),'utf8'));
  const env=selectSecrets(local,target);
  await verifyAccess(target.origin);
  console.log('PASS Anonymous page and API are protected by Cloudflare Access');
  const admin=createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,options);
  const ids=[];
  const marker=randomUUID().replaceAll('-','');
  const accounts=['a','b'].map(label=>({email:'payfence-hosted-'+label+'-'+marker+'@example.com',password:secretPassword()}));
  const entry={name:'Hosted test '+marker.slice(0,8),amount:199,currency:'INR',cycle:'monthly',category:'Software',nextDate:'2099-01-15',status:'active',review:true,notes:'Synthetic hosted fixture'};
  let browser,phase='initialization',fixturesStarted=false;
  try{
    await assertEmptyProject(admin);
    console.log('PASS Dedicated staging database and Auth are empty');
    phase='Cloudflare Access authentication in the normal browser';
    const accessToken=acquireAccessToken(target.origin);
    await verifyCliAccess(target.origin,accessToken);
    console.log('PASS Cloudflare CLI authenticated the exact protected staging API');
    phase='opening a temporary test browser';
    // On Windows, use the installed Edge browser without downloading binaries.
    // No persistent user profile, screenshots, traces or cookie export.
    const executable=process.env.PAYFENCE_CHROMIUM_PATH;
    browser=await chromium.launch({headless:false,...(executable?{executablePath:executable}:process.platform==='win32'?{channel:'msedge'}:{})});
    const context=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:false});
    // Access's documented application cookie carries the scoped JWT. Bind it
    // to this exact HTTPS host only, not to all browser requests or redirects.
    await context.addCookies([{name:'CF_Authorization',value:accessToken,url:target.origin,httpOnly:true,secure:true,sameSite:'Lax'}]);
    const page=await context.newPage();
    page.setDefaultTimeout(30000);
    const api=(path,method='GET',body)=>context.request.fetch(target.origin+'/api/'+path,{method,headers:{Origin:target.origin},...(body!==undefined?{data:body}:{}),maxRedirects:0,timeout:30000});
    const status=async(path,method,body,code,label)=>{
      const response=await api(path,method,body);verify(response.status()===code,label+' (HTTP '+code+')');return response;
    };
    const session=async(email)=>{
      const response=await status('session','GET',undefined,200,'PayFence session works through Access');
      verify((await response.json()).email===email,'Session is the expected disposable account');
      verify(response.headers()['cache-control']==='no-store','Session response cannot be cached');
    };
    const logout=async()=>{
      await status('auth/logout','POST',undefined,200,'PayFence logout');
      await status('session','GET',undefined,401,'Signed-out PayFence session denied');
    };
    const confirmAccount=async(account)=>{
      fixturesStarted=true;
      const result=await admin.auth.admin.generateLink({type:'signup',email:account.email,password:account.password});
      if(result.data?.user?.id)ids.push(result.data.user.id);
      verify(!result.error&&!!result.data?.properties?.hashed_token,'Created a synthetic signup link without sending email');
      const preview=await status('auth/confirm?'+new URLSearchParams({type:'email',token_hash:result.data.properties.hashed_token}),'GET',undefined,200,'Hosted confirmation page');
      verify(!preview.headersArray().some(h=>h.name.toLowerCase()==='set-cookie'&&/^pf_(access|refresh)=/i.test(h.value)),'Link preview establishes no PayFence session');
      const response=await status('auth/confirm','POST',{type:'email',token_hash:result.data.properties.hashed_token,email:account.email},303,'Hosted account confirmation');
      verify(response.headers().location===target.origin+'/?auth=confirmed','Confirmation redirects to protected staging');
      const cookies=response.headersArray().filter(x=>x.name.toLowerCase()==='set-cookie').map(x=>x.value);
      verify(cookies.length>=2&&cookies.every(x=>/HttpOnly/i.test(x)&&/Secure/i.test(x)&&/SameSite=Lax/i.test(x)&&/Path=\/api/i.test(x)),'Real HTTPS session cookies are secure');
      await session(account.email);
    };
    const openDashboard=async()=>{
      await page.goto(target.origin+'/',{waitUntil:'domcontentloaded'});
      await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
    };
    const nav=async(name)=>{await page.getByRole('button',{name,exact:true}).click();await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();};
    phase='verifying authorized test browser';
    await page.goto(target.origin+'/',{waitUntil:'domcontentloaded',timeout:60000});
    if(new URL(page.url()).origin!==target.origin)throw Error('CHECK: Access did not accept the app-scoped token in the temporary browser. No fixtures created.');
    await page.getByRole('button',{name:'Explore sample dashboard'}).waitFor({state:'visible',timeout:30000});
    const cfg=await status('config','GET',undefined,200,'Authenticated deployed API configuration');
    const config=await cfg.json();
    verify(config.configured===true&&!config.turnstileSiteKey,'Deployed PayFence connected; Turnstile intentionally deferred');
    await status('session','GET',undefined,401,'Access alone does not authenticate PayFence');
    await assertEmptyProject(admin); // recheck after waiting for manual sign-in
    let pageErrors=0;
    page.on('pageerror',()=>pageErrors++);
    phase='confirming account A and creating a mobile subscription';
    await confirmAccount(accounts[0]);
    await page.setViewportSize({width:390,height:844});
    await openDashboard();
    await page.getByRole('button',{name:'Add subscription'}).click();
    await page.getByLabel('Name',{exact:true}).fill(entry.name);
    await page.getByLabel('Amount',{exact:true}).fill(String(entry.amount));
    await page.getByLabel('Renewal date',{exact:true}).fill(entry.nextDate);
    await page.getByLabel('Flag for review').check();
    await page.getByRole('button',{name:'Save subscription'}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await nav('Subscriptions');
    await expect(page.getByText(entry.name,{exact:true})).toBeVisible();
    const listA=await (await status('subscriptions','GET',undefined,200,'Hosted account A list')).json();
    const item=listA.items.find(x=>x.name===entry.name);
    verify(listA.items.length===1&&!!item?.id&&Number(item.amount)===199,'Mobile UI created a persisted subscription');
    phase='responsive layout checks';
    for(const width of [320,390,768,1280]){
      await page.setViewportSize({width,height:844});
      for(const name of ['Overview','Subscriptions','Renewal review','Settings']){
        await nav(name);
        // The heading is rendered even while the authenticated preferences query
        // is pending. Wait until the account controls are actually mounted.
        if(name==='Settings')await expect(page.getByRole('heading',{name:'Account and data',exact:true})).toBeVisible();
        await page.evaluate(()=>Promise.race([new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))),new Promise(done=>setTimeout(done,250))]));
        const measurements=await page.evaluate(layoutMeasurements);
        if(measurements.scroll>measurements.inner+1||name==='Settings'&&width===320){
          let localAssets=[];
          try{localAssets=localBuildAssets(readFileSync(new URL('../dist/staging/client/index.html',import.meta.url),'utf8'));}catch{}
          console.log('LAYOUT '+JSON.stringify({page:name,width,browser:browser.version(),localAssets,...measurements}));
        }
        if(measurements.scroll>measurements.inner+1)throw Error('CHECK: Horizontal overflow in '+name+' at '+width+'px (see LAYOUT above)');
        if(width<=760){
          await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
          verify(await page.getByRole('navigation',{name:'Main navigation'}).evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1;}),'Mobile navigation remains reachable: '+name+' at '+width+'px');
        }
      }
      console.log('PASS All four screens fit '+width+'px viewport');
    }
    await status('preferences','PUT',{emailReminders:false,leadDays:7},200,'Account A stores non-email preferences');
    await logout();
    phase='confirming account B and testing hosted account isolation';
    await confirmAccount(accounts[1]);
    const listB=await (await status('subscriptions','GET',undefined,200,'Hosted account B list')).json();
    verify(listB.items.length===0,'Account B cannot see account A subscription');
    await status('subscriptions/'+item.id,'PUT',{...entry,amount:1},404,'Account B cannot modify account A subscription');
    await status('subscriptions/'+item.id,'DELETE',undefined,404,'Account B cannot delete account A subscription');
    const prefs=await (await status('preferences','GET',undefined,200,'Account B preferences')).json();
    verify(!prefs.emailReminders&&prefs.leadDays===3,'Account B preferences are isolated');
    await logout();
    phase='real password login, persistence, edit and review';
    await page.setViewportSize({width:390,height:844});
    await page.goto(target.origin+'/',{waitUntil:'domcontentloaded'});
    await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
    await page.getByLabel('Email',{exact:true}).fill(accounts[0].email);
    await page.getByLabel('Password',{exact:true}).fill(accounts[0].password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
    await session(accounts[0].email);
    await nav('Subscriptions');
    await expect(page.getByText(entry.name,{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Edit '+entry.name}).click();
    await page.getByLabel('Amount',{exact:true}).fill('299');
    await page.getByRole('button',{name:'Save subscription'}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await nav('Renewal review');
    await expect(page.getByText(entry.name,{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Confirm renewal'}).click();
    await page.getByRole('dialog',{name:'Confirm renewal'}).getByRole('button',{name:'Confirm renewal'}).click();
    await expect(page.getByText(entry.name,{exact:true})).toHaveCount(0);
    const updated=(await (await status('subscriptions','GET',undefined,200,'Hosted updated list')).json()).items[0];
    verify(updated.id===item.id&&Number(updated.amount)===299&&!updated.review&&updated.nextDate==='2099-02-15','Password login, edit, persistence and renewal review work');
    phase='mobile CSV import and duplicate protection';
    await page.getByRole('button',{name:'Import',exact:true}).click();
    const csv='name,amount,currency,cycle,category,nextDate,status,review,notes\nSynthetic hosted CSV,399,INR,monthly,Other,2099-03-15,active,false,';
    await page.getByLabel('CSV file').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await expect(page.getByText('Review 1 candidates')).toBeVisible();
    await page.getByRole('button',{name:'Import 1 subscriptions'}).click();
    await nav('Subscriptions');
    await expect(page.getByText('Synthetic hosted CSV',{exact:true})).toBeVisible();
    const imported=(await (await status('subscriptions','GET',undefined,200,'Hosted imported list')).json()).items;
    verify(imported.length===2,'Mobile CSV import persisted a synthetic subscription');
    const {id:unused,...duplicate}=imported.find(x=>x.name==='Synthetic hosted CSV');
    const dup=await (await status('import','POST',{items:[duplicate]},200,'Duplicate import')).json();
    verify(dup.count===0,'Duplicate import does not create a second row');
    await page.getByRole('button',{name:'Edit '+entry.name}).click();
    page.once('dialog',d=>d.accept());
    await page.getByRole('button',{name:'Delete',exact:true}).click();
    await expect(page.getByText(entry.name,{exact:true})).toHaveCount(0);
    phase='hosted recovery and account deletion';
    await logout();
    const recovery=await admin.auth.admin.generateLink({type:'recovery',email:accounts[0].email});
    verify(!recovery.error&&!!recovery.data?.properties?.hashed_token,'Generated recovery link without email');
    await status('auth/confirm?'+new URLSearchParams({type:'recovery',token_hash:recovery.data.properties.hashed_token}),'GET',undefined,200,'Hosted recovery confirmation page');
    const confirmed=await status('auth/confirm','POST',{type:'recovery',token_hash:recovery.data.properties.hashed_token,email:accounts[0].email},303,'Hosted recovery confirmation');
    verify(confirmed.headers().location===target.origin+'/?auth=recovery','Recovery redirects to correct staging page');
    await page.goto(target.origin+'/?auth=recovery',{waitUntil:'domcontentloaded'});
    await expect(page.getByRole('heading',{name:'Choose a new password'})).toBeVisible();
    const newPassword=secretPassword();
    await page.getByLabel('Password',{exact:true}).fill(newPassword);
    await page.getByRole('button',{name:'Update password'}).click();
    await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
    await session(accounts[0].email);
    await nav('Settings');
    await page.getByRole('button',{name:'Delete account',exact:true}).click();
    await page.getByLabel('Current password',{exact:true}).fill(newPassword);
    await page.getByRole('button',{name:'Permanently delete',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
    await status('session','GET',undefined,401,'Deleted account session no longer works');
    verify(pageErrors===0,'No uncaught application JavaScript errors during hosted tests');
    console.log('Hosted browser/API tests passed. No emails sent.');
  }catch(e){
    // Playwright/provider diagnostics can contain one-time token URLs or other
    // sensitive data; only print our own safe test label.
    console.error(e?.message?.startsWith('CHECK:')?e.message:'Hosted check failed at '+phase+'. Details hidden to protect credentials and one-time links.');
    process.exitCode=1;
  }finally{
    if(browser)await browser.close().catch(()=>{});
    for(const id of ids){
      try{
        const removed=await admin.auth.admin.deleteUser(id);
        if(removed.error&&removed.error.status!==404)throw Error();
        const tables=await Promise.all(['subscriptions','preferences','reminder_outbox'].map(t=>admin.from(t).select('*',{count:'exact',head:true}).eq('user_id',id)));
        if(!tables.every(t=>!t.error&&t.count===0))throw Error();
        console.log('PASS Disposable account and dependent rows removed');
      }catch{console.error('Cleanup needs attention: inspect only this run’s payfence-hosted-* synthetic accounts in the dedicated staging project.');process.exitCode=1;}
    }
    // Do not assert emptiness or suggest cleanup if we aborted on a nonempty project.
    if(fixturesStarted){
      try{await assertEmptyProject(admin);console.log('PASS Staging database and Auth returned to empty');}
      catch{console.error('Staging did not return to empty. Review synthetic fixtures before retrying.');process.exitCode=1;}
    }
  }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await main();}catch(e){console.error(e?.message?.startsWith('Usage:')||e?.message?.startsWith('Access challenge')||e?.message?.startsWith('Could not verify staging')?e.message:'Hosted test initialization failed. Check .dev.vars, staging URL and project reference. No fixtures created.');process.exitCode=1;}
}
