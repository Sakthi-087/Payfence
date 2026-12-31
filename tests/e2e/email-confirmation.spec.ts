import {test,expect} from '@playwright/test';
import {confirmationPage,confirmationHeaders} from '../../src/worker/confirmation';

test('native mobile confirmation form keeps the link out of Referer and announces the new session to other tabs',async({page,context,baseURL})=>{
 const oldEmail='old@example.com',newEmail='new@example.com';
 const origin=new URL(baseURL!).origin;
 let currentEmail=oldEmail,submissions=0;
 const config={configured:true,turnstileSiteKey:null,emailRemindersConfigured:false};
 await context.route('**/api/**',async route=>{
  const r=route.request(),path=new URL(r.url()).pathname;
  if(path==='/api/auth/confirm'){
   if(r.method()==='GET')return route.fulfill({status:200,headers:confirmationHeaders,body:confirmationPage({token_hash:'synthetic-link-hash',type:'email'})});
   submissions++;
   expect(r.method()).toBe('POST');
   expect(new URL(r.url()).search).toBe('');
   const headers=await r.allHeaders();
   expect(headers.origin).toBe(origin);
   expect(headers.referer??'').not.toContain('synthetic-link-hash');
   const fields=new URLSearchParams(r.postData()??'');
   expect(Object.fromEntries(fields)).toEqual({token_hash:'synthetic-link-hash',type:'email',email:newEmail});
   currentEmail=newEmail;
   return route.fulfill({status:303,headers:{location:origin+'/?auth=confirmed'}});
  }
  const expected=r.headers()['x-payfence-account'];
  if(expected&&expected!==encodeURIComponent(currentEmail))return route.fulfill({status:409,json:{code:'account_changed',error:'Account changed'}});
  const data:Record<string,unknown>={'/api/config':config,'/api/session':{email:currentEmail},'/api/subscriptions':{items:[]},'/api/preferences':{emailReminders:false,leadDays:3}};
  return path in data?route.fulfill({json:data[path]}):route.fulfill({status:401,json:{error:'Unexpected fixture'}});
 });
 const other=await context.newPage();
 await other.goto('/');
 await other.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(other.locator('main').getByText(oldEmail,{exact:true})).toBeVisible();
 await page.setViewportSize({width:320,height:760});
 await page.goto('/api/auth/confirm?type=email&token_hash=synthetic-link-hash');
 await expect(page.getByRole('heading',{name:'Confirm your email'})).toBeVisible();
 expect(submissions).toBe(0);
 const email=page.getByLabel('Your email address');
 await expect(email).toHaveValue('');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
 await email.fill(newEmail);
 await page.getByRole('button',{name:'Confirm and sign in'}).click();
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
 await expect(page).toHaveURL(origin+'/');
 await expect(other.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
 await other.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(other.locator('main').getByText(newEmail,{exact:true})).toBeVisible();
 await expect(other.getByText(oldEmail,{exact:true})).toHaveCount(0);
 expect(submissions).toBe(1);
});
