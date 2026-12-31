import {test,expect,type Page} from '@playwright/test';

async function enterSettings(page:Page){
 await page.setViewportSize({width:320,height:740});
 await page.goto('/');
 await page.getByRole('button',{name:'Explore sample dashboard'}).click();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
}
async function dispatchInstall(page:Page,outcome:'accepted'|'dismissed'){
 await page.evaluate(result=>{
  const event=new Event('beforeinstallprompt',{cancelable:true});
  Object.assign(event,{prompt:async()=>{document.documentElement.dataset.installPrompts=String(Number(document.documentElement.dataset.installPrompts||0)+1);},userChoice:Promise.resolve({outcome:result})});
  window.dispatchEvent(event);
 },outcome);
}

test('installation is explicit, one-use, and honours browser dismissal',async({page})=>{
 await enterSettings(page);
 await expect(page.getByText('Install from your browser')).toBeVisible();
 await dispatchInstall(page,'dismissed');
 const install=page.getByRole('button',{name:'Install PayFence',exact:true});
 await expect(install).toBeVisible();
 expect(await page.locator('html').getAttribute('data-install-prompts')).toBeNull();
 await install.click();
 await expect(page.getByText(/Installation dismissed/)).toBeVisible();
 await expect(install).toHaveCount(0);
 expect(await page.locator('html').getAttribute('data-install-prompts')).toBe('1');
 await dispatchInstall(page,'accepted');
 await install.click();
 await expect(page.getByText(/Installation accepted/)).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
 await expect(page.getByText('PayFence is installed in this browser.')).toBeVisible();
 await expect(install).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
 expect(await page.evaluate(async()=>('serviceWorker' in navigator?await navigator.serviceWorker.getRegistrations():[]).length)).toBe(0);
});

test('install event is retained before opening Settings, and no prompt opens automatically',async({page})=>{
 await page.goto('/');
 await expect(page.getByRole('button',{name:'Explore sample dashboard'})).toBeVisible();
 await dispatchInstall(page,'accepted');
 await page.getByRole('button',{name:'Explore sample dashboard'}).click();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(page.getByRole('button',{name:'Install PayFence',exact:true})).toBeVisible();
 expect(await page.locator('html').getAttribute('data-install-prompts')).toBeNull();
});

test('standalone launch does not offer duplicate installation',async({page})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true,configurable:true}));
 await enterSettings(page);
 await expect(page.getByText('PayFence is installed in this browser.')).toBeVisible();
 await expect(page.getByText('Install from your browser')).toHaveCount(0);
});

const cfg={configured:true,turnstileSiteKey:null,emailRemindersConfigured:false};
test('slow startup checks account session before rendering sign-in or loading dashboard',async({page})=>{
 let release!:()=>void;
 const waiting=new Promise<void>(resolve=>release=resolve);
 let sessionRequested=false;
 await page.route('**/api/config',r=>r.fulfill({json:cfg}));
 await page.route('**/api/session',async r=>{sessionRequested=true;await waiting;await r.fulfill({json:{email:'fixture@example.com'}});});
 await page.route('**/api/subscriptions',r=>r.fulfill({json:{items:[]}}));
 await page.route('**/api/preferences',r=>r.fulfill({json:{emailReminders:false,leadDays:3}}));
 await page.goto('/');
 try{
  await expect.poll(()=>sessionRequested).toBe(true);
  await expect(page.getByRole('heading',{name:'Loading PayFence…'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Welcome back'})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Overview',exact:true})).toHaveCount(0);
 }finally{release();}
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
});

test('startup outage offers retry, and a genuine signed-out session shows login',async({page})=>{
 let calls=0;
 await page.route('**/api/config',r=>r.fulfill({json:cfg}));
 await page.route('**/api/session',r=>r.fulfill({status:++calls===1?503:401,json:{error:'Synthetic service error'}}));
 await page.route('**/api/auth/refresh',r=>r.fulfill({status:401,json:{error:'Not signed in'}}));
 await page.goto('/');
 await expect(page.getByRole('heading',{name:'Unable to connect'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Welcome back'})).toHaveCount(0);
 await page.getByRole('button',{name:'Retry connection'}).click();
 await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
});

test('sign-in does not load the dashboard or its spending chart until requested',async({page})=>{
 const workspace:string[]=[],charts:string[]=[];
 page.on('request',r=>{
  const path=new URL(r.url()).pathname;
  if(/\/(?:src\/Workspace\.tsx|assets\/Workspace-[\w-]+\.js)$/.test(path))workspace.push(path);
  if(/\/(?:src\/components\/SpendChart\.tsx|assets\/SpendChart-[\w-]+\.js)$/.test(path))charts.push(path);
 });
 await page.goto('/');
 await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
 expect(workspace).toEqual([]);expect(charts).toEqual([]);
 await page.getByRole('button',{name:'Explore sample dashboard'}).click();
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
 await expect.poll(()=>workspace.length).toBeGreaterThan(0);
 await expect(page.getByRole('list',{name:'Estimated monthly spending by category'})).toBeVisible();
});
