import {test,expect} from '@playwright/test';
const config={configured:true,turnstileSiteKey:null,emailRemindersConfigured:false};
test('interrupted sign-out hides account data until the browser receives a valid logout confirmation',async({page})=>{
 let attempts=0;
 await page.route('**/api/**',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/api/auth/logout')return r.fulfill(++attempts===1?{status:503,json:{error:'Synthetic outage'}}:{json:{ok:true,revocationConfirmed:false}});
  const data:Record<string,unknown>={'/api/config':config,'/api/session':{email:'fictional-account@example.com'},'/api/subscriptions':{items:[]},'/api/preferences':{emailReminders:false,leadDays:3}};
  return path in data?r.fulfill({json:data[path]}):r.fulfill({status:401,json:{error:'Unexpected fixture request'}});
 });
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(page.locator('main').getByText('fictional-account@example.com',{exact:true})).toBeVisible();
 await page.locator('main').getByRole('button',{name:'Sign out',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Sign-out not confirmed'})).toBeVisible();
 await expect(page.getByText('fictional-account@example.com',{exact:true})).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Retry sign-out'}).click();
 await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
 await expect(page.getByText('Signed out on this device. Server session revocation could not be confirmed.')).toBeVisible();
 expect(attempts).toBe(2);
});
test('malformed successful data responses show unavailable states rather than fabricated defaults',async({page})=>{
 await page.route('**/api/**',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/api/config')return r.fulfill({json:config});
  if(path==='/api/session')return r.fulfill({json:{email:'fixture@example.com'}});
  return r.fulfill({json:{}});
 });
 await page.goto('/');
 await expect(page.getByText('Could not load your subscriptions. Totals are unavailable.')).toBeVisible();
 await expect(page.getByRole('heading',{name:'Start with one subscription'})).toHaveCount(0);
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(page.getByRole('button',{name:'Retry preferences'})).toBeVisible();
 await expect(page.getByLabel('Email renewal reminders')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Export CSV'})).toBeDisabled();
});
