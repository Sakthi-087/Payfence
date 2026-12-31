import {test,expect} from '@playwright/test';

test('an installed shell opens a generic fallback offline and recovers online',async({page,context})=>{
 await page.goto('/');
 // Normal Vite development intentionally does not auto-register a worker.
 // Exercise the production worker file explicitly in a fresh isolated context.
 await page.evaluate(async()=>{
  await navigator.serviceWorker.register('/offline-worker.js',{scope:'/',updateViaCache:'none'});
  await navigator.serviceWorker.ready;
 });
 await page.reload();
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const cacheKeys=await page.evaluate(()=>caches.keys());
 expect(cacheKeys).toEqual([]);
 await context.setOffline(true);
 try{
  const response=await page.goto('/',{waitUntil:'domcontentloaded'});
  expect(response?.status()).toBe(503);
  await expect(page.getByRole('heading',{name:"You're not connected"})).toBeVisible();
  await expect(page.getByRole('link',{name:'Try again'})).toBeVisible();
  await expect(page.getByLabel('Email',{exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>caches.keys())).toEqual([]);
 }finally{await context.setOffline(false);}
 await page.getByRole('link',{name:'Try again'}).click();
 await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
 expect(await page.evaluate(()=>caches.keys())).toEqual([]);
});

test('offline mode blocks writes, retains a draft, and does not send it on reconnect',async({page,context})=>{
 let writes=0;
 const replies:Record<string,unknown>={
  '/api/config':{configured:true,turnstileSiteKey:null,emailRemindersConfigured:false},
  '/api/session':{email:'fictional@example.com'},
  '/api/subscriptions':{items:[]},
  '/api/preferences':{emailReminders:false,leadDays:3}
 };
 await page.route('**/api/**',route=>{
  if(route.request().method()!=='GET'){writes++;return route.fulfill({status:400,json:{error:'Unexpected write'}});}
  const path=new URL(route.request().url()).pathname;
  return route.fulfill({json:replies[path]??{}});
 });
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');
 await page.getByRole('button',{name:'Add first subscription'}).click();
 const modal=page.getByRole('dialog',{name:'Add subscription'});
 await modal.getByLabel('Name',{exact:true}).fill('Fictional offline draft');
 await modal.getByLabel('Amount',{exact:true}).fill('19');
 await context.setOffline(true);
 try{
  await expect(modal.getByText("You're offline",{exact:true})).toBeVisible();
  await expect(modal.getByRole('button',{name:'Save subscription'})).toBeDisabled();
  await expect(modal.getByLabel('Name',{exact:true})).toHaveValue('Fictional offline draft');
  await expect(modal.getByRole('button',{name:'Cancel',exact:true})).toBeEnabled();
  expect(writes).toBe(0);
 }finally{await context.setOffline(false);}
 await expect(modal.getByRole('button',{name:'Save subscription'})).toBeEnabled();
 await expect(modal.getByLabel('Name',{exact:true})).toHaveValue('Fictional offline draft');
 await modal.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(modal).toHaveCount(0);
 expect(writes).toBe(0);
});

test('offline sign-out still hides the account without claiming success',async({page,context})=>{
 const replies:Record<string,unknown>={
  '/api/config':{configured:true,turnstileSiteKey:null,emailRemindersConfigured:false},
  '/api/session':{email:'fictional@example.com'},
  '/api/subscriptions':{items:[]},'/api/preferences':{emailReminders:false,leadDays:3}
 };
 let logoutRequests=0;
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/auth/logout'){logoutRequests++;return route.fulfill({json:{ok:true,revocationConfirmed:true}});}
  return route.fulfill({json:replies[path]??{}});
 });
 await page.goto('/');
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(page.locator('main').getByText('fictional@example.com',{exact:true})).toBeVisible();
 await context.setOffline(true);
 try{
  await expect(page.getByText("You're offline",{exact:true})).toBeVisible();
  await page.locator('main').getByRole('button',{name:'Sign out',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Sign-out not confirmed'})).toBeVisible();
  await expect(page.getByText('fictional@example.com',{exact:true})).toHaveCount(0);
  expect(logoutRequests).toBe(0);
 }finally{await context.setOffline(false);}
 await page.getByRole('button',{name:'Retry sign-out'}).click();
 await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
 expect(logoutRequests).toBe(1);
});
