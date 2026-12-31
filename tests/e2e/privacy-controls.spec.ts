import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const cfg={configured:true,turnstileSiteKey:null,emailRemindersConfigured:false};
const email='synthetic@example.com';
const item={id:'00000000-0000-4000-8000-000000000002',name:'Private fictional subscription',amount:12,currency:'INR',cycle:'monthly',category:'Other',nextDate:'2027-01-01',status:'active',review:false,notes:''};
const prefs={emailReminders:false,leadDays:3};

test('mobile account export retrieves fresh, validated data and downloads JSON',async({page})=>{
 await page.setViewportSize({width:320,height:760});
 let exports=0;
 await page.route('**/api/**',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/api/account/export'){
   exports++;
   expect(r.request().headers()['x-payfence-account']).toBe(encodeURIComponent(email));
   return r.fulfill({json:{formatVersion:1,exportedAt:'2026-12-30T00:00:00Z',account:{email},subscriptions:[item],preferences:prefs}});
  }
  const data:Record<string,unknown>={'/api/config':cfg,'/api/session':{email},'/api/subscriptions':{items:[]},'/api/preferences':prefs};
  return path in data?r.fulfill({json:data[path]}):r.fulfill({status:401,json:{error:'Unexpected fixture'}});
 });
 await page.goto('/');
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(page.getByText('Saved status: Off.')).toBeVisible();
 const downloadPromise=page.waitForEvent('download');
 await page.getByRole('button',{name:'Export account JSON'}).click();
 const download=await downloadPromise;
 expect(download.suggestedFilename()).toBe('payfence-account.json');
 const data=JSON.parse(await readFile((await download.path())!,'utf8'));
 expect(data.subscriptions).toEqual([item]);expect(data.preferences).toEqual(prefs);expect(exports).toBe(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
});

test('same-browser sign-out clears another live tab and discards its account workspace',async({context,page})=>{
 let signedIn=true;
 await context.route('**/api/**',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/api/config')return r.fulfill({json:cfg});
  if(path==='/api/auth/logout'){signedIn=false;return r.fulfill({json:{ok:true,revocationConfirmed:true}});}
  if(!signedIn)return r.fulfill({status:401,json:{error:'Sign in to continue.'}});
  const data:Record<string,unknown>={'/api/session':{email},'/api/subscriptions':{items:[item]},'/api/preferences':prefs};
  return path in data?r.fulfill({json:data[path]}):r.fulfill({status:401,json:{error:'Unexpected fixture'}});
 });
 const other=await context.newPage();
 await page.goto('/');await other.goto('/');
 await other.getByRole('button',{name:'Subscriptions',exact:true}).click();
 await expect(other.getByText(item.name,{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.locator('main').getByRole('button',{name:'Sign out',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
 await expect(other.getByRole('heading',{name:'Welcome back'})).toBeVisible();
 await expect(other.getByText(item.name,{exact:true})).toHaveCount(0);
 const stored=await other.evaluate(()=>Object.entries(localStorage));
 expect(stored).toEqual([['payfence-session-change-v1',expect.stringMatching(/^[0-9a-f]{32}$/)]]);
});
