import {test,expect,type Page} from '@playwright/test';
import type {Subscription} from '../../src/shared/domain';

const config={configured:true,turnstileSiteKey:null,emailRemindersConfigured:true};
const fixture:Subscription={id:'fixture-usd',name:'Fictional cloud service',amount:12,currency:'USD',category:'Software',cycle:'monthly',nextDate:'2099-01-15',status:'active',review:false,notes:''};
async function noOverflow(page:Page){
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
}

test('empty mobile account guides its first subscription, then shows real totals',async({page})=>{
 let items:Subscription[]=[];
 const writes:string[]=[];
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname,method=route.request().method();
  if(method==='POST'&&path==='/api/subscriptions'){
   writes.push(path);
   const item={...route.request().postDataJSON(),id:'fixture-first'};
   items=[item];return route.fulfill({status:201,json:{item}});
  }
  const responses:Record<string,unknown>={'/api/config':config,'/api/session':{email:'fixture@example.com'},'/api/subscriptions':{items},'/api/preferences':{emailReminders:false,leadDays:3}};
  if(method==='GET'&&path in responses)return route.fulfill({json:responses[path]});
  writes.push(path);return route.fulfill({status:400,json:{error:'Unexpected fixture request'}});
 });
 await page.setViewportSize({width:320,height:740});
 await page.goto('/');
 await expect(page.getByRole('heading',{name:'Start with one subscription'})).toBeVisible();
 await expect(page.getByText('Estimated monthly spend',{exact:true})).toHaveCount(0);
 await noOverflow(page);
 await page.getByRole('button',{name:'Import a CSV',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Import subscriptions'})).toBeVisible();
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await page.getByRole('button',{name:'Add first subscription',exact:true}).click();
 await page.getByLabel('Name',{exact:true}).fill('First fictional service');
 await page.getByLabel('Amount',{exact:true}).fill('199');
 await page.getByRole('button',{name:'Save subscription',exact:true}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Start with one subscription'})).toHaveCount(0);
 await expect(page.locator('.metric.featured strong')).toHaveText(/199/);
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(page.getByLabel('Email renewal reminders')).not.toBeChecked();
 expect(writes).toEqual(['/api/subscriptions']);
 await noOverflow(page);
});

test('failed loads never pretend to be empty spending or default reminder consent',async({page})=>{
 let recordsAvailable=false,prefsAvailable=false;
 const writes:string[]=[];
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname,method=route.request().method();
  if(method==='GET'){
   if(path==='/api/config')return route.fulfill({json:config});
   if(path==='/api/session')return route.fulfill({json:{email:'fixture@example.com'}});
   if(path==='/api/subscriptions')return recordsAvailable?route.fulfill({json:{items:[fixture]}}):route.fulfill({status:503,json:{error:'Synthetic outage'}});
   if(path==='/api/preferences')return prefsAvailable?route.fulfill({json:{emailReminders:true,leadDays:7}}):route.fulfill({status:503,json:{error:'Synthetic outage'}});
  }
  writes.push(path);return route.fulfill({status:400,json:{error:'Unexpected fixture request'}});
 });
 await page.setViewportSize({width:320,height:740});
 await page.goto('/');
 await expect(page.getByText('Could not load your subscriptions. Totals are unavailable.')).toBeVisible();
 await expect(page.getByRole('heading',{name:'Start with one subscription'})).toHaveCount(0);
 await expect(page.getByText('Estimated monthly spend',{exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Add subscription',exact:true})).toBeDisabled();
 await expect(page.getByRole('button',{name:'Import',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(page.getByRole('button',{name:'Retry preferences'})).toBeVisible();
 await expect(page.getByLabel('Email renewal reminders')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Save preferences'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Export CSV'})).toBeDisabled();
 prefsAvailable=true;
 await page.getByRole('button',{name:'Retry preferences'}).click();
 await expect(page.getByLabel('Email renewal reminders')).toBeChecked();
 await expect(page.getByLabel('Send before renewal')).toHaveValue('7');
 recordsAvailable=true;
 await page.getByRole('button',{name:'Retry subscriptions'}).click();
 await expect(page.getByRole('button',{name:'Export CSV'})).toBeEnabled();
 await page.getByRole('button',{name:'Overview',exact:true}).click();
 await expect(page.getByLabel('Display currency')).toHaveValue('USD');
 await expect(page.locator('.metric.featured strong')).toHaveText(/12/);
 await noOverflow(page);
 expect(writes).toEqual([]);
});

for(const width of [320,390,768,1280]){
 test('signed-out consumer experience at '+width+'px',async({page,request})=>{
  await page.route('**/api/**',r=>r.fulfill(new URL(r.request().url()).pathname==='/api/config'?{json:config}:{status:401,json:{error:'Not signed in'}}));
  await page.setViewportSize({width,height:844});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Privacy notice (draft)'})).toHaveAttribute('href','/privacy.html');
  await expect(page.getByRole('link',{name:'Terms (draft)'})).toHaveAttribute('href','/terms.html');
  await noOverflow(page);
  const password=page.getByLabel('Password',{exact:true});
  await password.fill('synthetic-password');
  await page.getByRole('button',{name:'Show password'}).click();
  await expect(password).toHaveAttribute('type','text');
  await page.getByRole('button',{name:'Hide password'}).click();
  await expect(password).toHaveAttribute('type','password');
  await page.getByRole('button',{name:'Create an account'}).click();
  await expect(page.getByRole('heading',{name:'Create your account'})).toBeVisible();
  await expect(password).toHaveAttribute('type','password');
  await noOverflow(page);
  for(const path of ['/privacy.html','/terms.html']){
   const result=await request.get(path);
   expect(result.ok()).toBe(true);
   const content=await result.text();
   expect(content).toContain('noindex,nofollow');
   expect(content).toContain('Not yet effective');
   await page.goto(path);
   await expect(page.getByText('Not yet effective',{exact:true})).toBeVisible();
   await noOverflow(page);
  }
 });
}
