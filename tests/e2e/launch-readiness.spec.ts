import {test,expect,type Page} from '@playwright/test';

// Fully synthetic challenge. No real Turnstile, credentials, provider email
// or account deletion requests leave the browser in these tests.
const stub=`
let serial=0,loaded=false;const widgetCallbacks=new Map();
const onload=new URL(document.currentScript.src).searchParams.get('onload');
window.turnstile={
 // Real Turnstile rejects ready() on an async script. The stub must too.
 ready:()=>{throw Error('Cannot use ready() with async script')},
 render:(el,opts)=>{
  if(!loaded)throw Error('Render called before explicit onload');
  const id=String(++serial);
  el.dataset.mockId=id;el.dataset.mockSize=opts.size;el.dataset.mockTheme=opts.theme;widgetCallbacks.set(id,opts.callback);
  for(const [name,fn] of [
    ['Complete test challenge',()=>opts.callback('synthetic-token-'+id)],
    ['Expire test challenge',()=>opts['expired-callback']()],
    ['Fail test challenge',()=>opts['error-callback']('110200')]
  ]){
   const button=document.createElement('button');button.type='button';button.textContent=name;
   button.onclick=fn;el.append(button);
  }
  return id;
 },
 remove:id=>{const el=document.querySelector('[data-mock-id="'+id+'"]');if(el)el.replaceChildren();window.completeRemovedChallenge=()=>widgetCallbacks.get(id)('synthetic-removed-token-'+id);}
};
const ready=()=>{
 loaded=true;
 if(onload&&typeof window[onload]==='function')window[onload]();
};
setTimeout(ready,300);
`;
async function mocked(page:Page,{signedIn=false,siteKey=true,reminders=false,available=false,failFirstScript=false,holdScriptReady=false,accountFailureStatus=400,accountFailureMessage='Synthetic rejection'}={}){
 const calls:{path:string;body:unknown}[]=[];
 let scripts=0;
 await page.route('https://challenges.cloudflare.com/**',r=>{
  if(failFirstScript&&++scripts===1)return r.abort('failed');
  return r.fulfill({contentType:'application/javascript',body:holdScriptReady?stub.replace('setTimeout(ready,300);','window.releaseTestWidget=ready;'):stub});
 });
 await page.route('**/api/**',async r=>{
  const path=new URL(r.request().url()).pathname;
  if(r.request().method()==='GET'){
   const data:Record<string,unknown>={
    '/api/config':{configured:true,turnstileSiteKey:siteKey?'synthetic-site-key':null,emailRemindersConfigured:available},
    '/api/session':{email:'fixture@example.com'},
    '/api/subscriptions':{items:[]},
    '/api/preferences':{emailReminders:reminders,leadDays:3}
   };
   if(path==='/api/session'&&!signedIn)return r.fulfill({status:401,json:{error:'Not signed in'}});
   if(path in data)return r.fulfill({json:data[path]});
  }
  if(path==='/api/auth/refresh')return r.fulfill({status:401,json:{error:'Not signed in'}});
  calls.push({path,body:r.request().postDataJSON()});
  if(path==='/api/preferences')return r.fulfill({json:r.request().postDataJSON()});
  if(path==='/api/account')return r.fulfill({status:accountFailureStatus,json:{error:accountFailureMessage}});
  return r.fulfill({status:400,json:{error:'Synthetic rejection'}});
 });
 await page.setViewportSize({width:320,height:844});
 await page.goto('/');
 return calls;
}
test('challenge expiry, provider failure and retries require a fresh compact widget',async({page})=>{
 const calls=await mocked(page);
 await page.getByLabel('Email',{exact:true}).fill('fixture@example.com');
 await page.getByLabel('Password',{exact:true}).fill('synthetic-password');
 const signIn=page.getByRole('button',{name:'Sign in',exact:true});
 await expect(signIn).toBeDisabled();
 await expect(page.locator('[data-mock-size]')).toHaveAttribute('data-mock-size','compact');
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 await expect(signIn).toBeEnabled();
 await page.getByRole('button',{name:'Expire test challenge'}).click();
 await expect(signIn).toBeDisabled();
 await expect(page.getByText('Security check expired. Try again.')).toBeVisible();
 await page.getByRole('button',{name:'Retry security check'}).click();
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 await signIn.click();
 await expect(page.getByText('Synthetic rejection')).toBeVisible();
 await expect(signIn).toBeDisabled();
 expect(calls).toHaveLength(1);
 expect(calls[0]).toMatchObject({path:'/api/auth/login',body:{captchaToken:'synthetic-token-2'}});
 await page.getByRole('button',{name:'Fail test challenge'}).click();
 await expect(page.getByText('Security check unavailable. Try again. (code 110200)')).toBeVisible();
 await expect(signIn).toBeDisabled();
 await page.getByRole('button',{name:'Retry security check'}).click();
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 await expect(signIn).toBeEnabled();
 await page.getByRole('button',{name:'Forgot password?'}).click();
 await expect(page.getByRole('button',{name:'Send recovery link'})).toBeDisabled();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('switching auth forms during asynchronous loading uses one ready script and one widget',async({page})=>{
 let requests=0;
 page.on('request',r=>{if(r.url().startsWith('https://challenges.cloudflare.com/'))requests++;});
 await mocked(page,{holdScriptReady:true});
 await page.waitForFunction(()=>typeof (window as unknown as Record<string,unknown>).releaseTestWidget==='function');
 await page.getByRole('button',{name:'Forgot password?'}).click();
 const send=page.getByRole('button',{name:'Send recovery link'});
 await expect(send).toBeDisabled();
 await page.evaluate(()=>(window as unknown as {releaseTestWidget:()=>void}).releaseTestWidget());
 await expect(page.getByRole('button',{name:'Complete test challenge'})).toHaveCount(1);
 await expect(page.locator('[data-mock-id]')).toHaveAttribute('data-mock-id','1');
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 await expect(send).toBeEnabled();
 expect(requests).toBe(1);
});

test('failed challenge script remains fail-closed and retry loads a fresh script',async({page})=>{
 const calls=await mocked(page,{failFirstScript:true});
 const signIn=page.getByRole('button',{name:'Sign in',exact:true});
 await expect(page.getByText('Security check unavailable. Try again. (script loading)')).toBeVisible();
 await expect(signIn).toBeDisabled();
 await page.getByRole('button',{name:'Retry security check'}).click();
 await expect(page.locator('script[data-turnstile]')).toHaveCount(1);
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 await expect(signIn).toBeEnabled();
 expect(calls).toHaveLength(0);
});

test('account deletion invalidates the challenge on close and on rejected password',async({page})=>{
 const calls=await mocked(page,{signedIn:true});
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.getByRole('button',{name:'Delete account',exact:true}).click();
 const remove=page.getByRole('button',{name:'Permanently delete',exact:true});
 await expect(remove).toBeDisabled();
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 await expect(remove).toBeEnabled();
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await page.getByRole('button',{name:'Delete account',exact:true}).click();
 await expect(remove).toBeDisabled();
 await page.getByLabel('Current password').fill('synthetic-password');
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 await remove.click();
 await expect(page.getByText('Synthetic rejection')).toBeVisible();
 await expect(remove).toBeDisabled();
 expect(calls).toHaveLength(1);expect(calls[0]).toMatchObject({path:'/api/account',body:{captchaToken:'synthetic-token-2'}});
});

test('password confirmation refusal never refreshes or replays deletion and retry needs a new challenge',async({page})=>{
 const refreshes:string[]=[];
 page.on('request',r=>{if(new URL(r.url()).pathname==='/api/auth/refresh')refreshes.push(r.url());});
 const message='Password confirmation failed. Re-enter your PayFence password.';
 const calls=await mocked(page,{signedIn:true,accountFailureStatus:403,accountFailureMessage:message});
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.getByRole('button',{name:'Delete account',exact:true}).click();
 const password=page.getByLabel('Current password');
 await expect(password).toHaveAttribute('autocomplete','current-password');
 await password.fill('synthetic-wrong-password');
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 const remove=page.getByRole('button',{name:'Permanently delete',exact:true});
 await remove.click();
 await expect(page.getByText(message)).toBeVisible();
 await expect(remove).toBeDisabled();
 expect(calls).toHaveLength(1);
 expect(refreshes).toHaveLength(0);
 await password.fill('synthetic-new-password');
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 await remove.click();
 await expect(page.getByText(message)).toBeVisible();
 expect(calls).toHaveLength(2);
 expect(calls[0].body).toMatchObject({captchaToken:'synthetic-token-1'});
 expect(calls[1].body).toMatchObject({captchaToken:'synthetic-token-2'});
 expect(refreshes).toHaveLength(0);
});

test('unavailable delivery disables new opt-ins, but an existing opt-in can be revoked',async({page})=>{
 await mocked(page,{signedIn:true,siteKey:false});
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(page.getByLabel('Email renewal reminders')).toBeDisabled();
 await expect(page.getByText(/Email reminders are not available yet/)).toBeVisible();
});
test('unavailable delivery permits disabling previously enabled reminders',async({page})=>{
 const calls=await mocked(page,{signedIn:true,siteKey:false,reminders:true});
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 const checkbox=page.getByLabel('Email renewal reminders');
 await expect(checkbox).toBeChecked();
 await checkbox.uncheck();
 await page.getByRole('button',{name:'Save preferences'}).click();
 await expect(page.getByText('Preferences saved.')).toBeVisible();
 expect(calls).toMatchObject([{path:'/api/preferences',body:{emailReminders:false,leadDays:3}}]);
});
test('fully configured delivery allows new opt-in',async({page})=>{
 const calls=await mocked(page,{signedIn:true,siteKey:false,available:true});
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.getByLabel('Email renewal reminders').check();
 await page.getByLabel('Send before renewal').selectOption('7');
 await page.getByRole('button',{name:'Save preferences'}).click();
 await expect(page.getByText('Preferences saved.')).toBeVisible();
 expect(calls).toMatchObject([{path:'/api/preferences',body:{emailReminders:true,leadDays:7}}]);
});


test('challenge uses available form width, a light theme, and rejects callbacks from resized widgets',async({page})=>{
 const calls=await mocked(page);
 const challenge=page.locator('[data-mock-size]');
 const signIn=page.getByRole('button',{name:'Sign in',exact:true});
 await page.getByLabel('Email',{exact:true}).fill('fixture@example.com');
 await page.getByLabel('Password',{exact:true}).fill('synthetic-password');
 await expect(challenge).toHaveAttribute('data-mock-size','compact');
 await expect(challenge).toHaveAttribute('data-mock-theme','light');
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 await expect(signIn).toBeEnabled();
 await page.setViewportSize({width:390,height:844});
 await expect(challenge).toHaveAttribute('data-mock-size','flexible');
 await expect(signIn).toBeDisabled();
 await page.evaluate(()=>(window as unknown as {completeRemovedChallenge:()=>void}).completeRemovedChallenge());
 await expect(signIn).toBeDisabled();
 await page.getByRole('button',{name:'Complete test challenge'}).click();
 await expect(signIn).toBeEnabled();
 await page.setViewportSize({width:320,height:844});
 await expect(challenge).toHaveAttribute('data-mock-size','compact');
 await expect(signIn).toBeDisabled();
 await expect(page.getByRole('button',{name:'Complete test challenge'})).toHaveCount(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 expect(calls).toHaveLength(0);
});
