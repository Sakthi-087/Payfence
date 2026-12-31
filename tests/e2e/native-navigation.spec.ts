import {test,expect,type Page} from '@playwright/test';

async function sample(page:Page){
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');
 await page.getByRole('button',{name:'Explore sample dashboard'}).click();
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
}
async function nav(page:Page,name:string){
 await page.getByRole('button',{name,exact:true}).click();
 await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
}
async function traverse(page:Page,direction:'back'|'forward'){
 await page.evaluate(direction=>new Promise<void>(resolve=>{
  window.addEventListener('popstate',()=>requestAnimationFrame(()=>resolve()),{once:true});
  if(direction==='back')history.back();else history.forward();
 }),direction);
}

test('workspace tabs follow browser Back and Forward without URL or account data',async({page})=>{
 await sample(page);
 await nav(page,'Subscriptions');
 await nav(page,'Renewal review');
 await nav(page,'Settings');
 await traverse(page,'back');
 await expect(page.getByRole('heading',{name:'Renewal review',exact:true})).toBeVisible();
 await traverse(page,'back');
 await expect(page.getByRole('heading',{name:'Subscriptions',exact:true})).toBeVisible();
 await traverse(page,'forward');
 await expect(page.getByRole('heading',{name:'Renewal review',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Renewal review',exact:true})).toHaveAttribute('aria-current','page');
 const result=await page.evaluate(()=>({path:location.pathname,search:location.search,hash:location.hash,state:history.state}));
 expect(result.path).toBe('/');expect(result.search).toBe('');expect(result.hash).toBe('');
 expect(Object.keys(result.state).sort()).toEqual(['page','payfenceScope']);
});

test('Back closes an idle sheet, Forward cannot reopen a discarded draft',async({page})=>{
 await sample(page);
 await nav(page,'Subscriptions');
 await page.getByRole('button',{name:'Add subscription',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Add subscription'});
 await modal.getByLabel('Name',{exact:true}).fill('Do not restore this draft');
 expect(await page.evaluate(()=>Object.keys(history.state).sort())).toEqual(['dialog','page','payfenceScope']);
 await traverse(page,'back');
 await expect(modal).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Subscriptions',exact:true})).toBeVisible();
 await traverse(page,'forward');
 await expect(modal).toHaveCount(0);
 await page.getByRole('button',{name:'Add subscription',exact:true}).click();
 await expect(modal.getByLabel('Name',{exact:true})).toHaveValue('');
 await modal.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(modal).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>history.state?.dialog??null)).toBeNull();
 await nav(page,'Settings');
 await traverse(page,'back');
 await expect(page.getByRole('heading',{name:'Subscriptions',exact:true})).toBeVisible();
});

test('tapping outside a form preserves it; cancel confirmation keeps the draft',async({page})=>{
 await sample(page);
 await nav(page,'Subscriptions');
 await page.getByRole('button',{name:'Edit Creative software',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Edit subscription'});
 await modal.getByLabel('Amount',{exact:true}).fill('1234');
 await page.mouse.click(5,5);
 await expect(modal).toBeVisible();
 await expect(modal.getByLabel('Amount',{exact:true})).toHaveValue('1234');
 await modal.getByRole('button',{name:'Delete',exact:true}).click();
 await expect(modal.getByRole('heading',{name:'Remove this subscription?'})).toBeVisible();
 await expect(modal.getByRole('button',{name:'Remove subscription',exact:true})).toBeVisible();
 await modal.getByRole('button',{name:'Keep subscription',exact:true}).click();
 await expect(modal.getByLabel('Amount',{exact:true})).toHaveValue('1234');
 await expect(modal.getByRole('button',{name:'Save subscription',exact:true})).toBeEnabled();
 await modal.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(page.getByText('Creative software',{exact:true})).toBeVisible();
});

test('renewal confirmation has explicit date change and Cancel never mutates',async({page})=>{
 await sample(page);
 await nav(page,'Renewal review');
 const row=page.locator('.card > div').filter({hasText:'Creative software'}).filter({has:page.getByRole('button',{name:'Confirm renewal'})});
 await row.getByRole('button',{name:'Confirm renewal'}).click();
 const modal=page.getByRole('dialog',{name:'Confirm renewal'});
 await expect(modal.getByText('New expected date')).toBeVisible();
 await expect(modal.getByText('Creative software',{exact:true})).toBeVisible();
 await modal.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(modal).toHaveCount(0);
 await expect(row).toBeVisible();
});

test('same-document Back does not close an in-flight save',async({page})=>{
 let requests=0,started=false,release!:()=>void;
 const blocked=new Promise<void>(resolve=>release=resolve);
 const replies:Record<string,unknown>={
  '/api/config':{configured:true,turnstileSiteKey:null,emailRemindersConfigured:false},
  '/api/session':{email:'fictional@example.com'},
  '/api/subscriptions':{items:[]},'/api/preferences':{emailReminders:false,leadDays:3}
 };
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/subscriptions'&&route.request().method()==='POST'){
   requests++;started=true;await blocked;
   return route.fulfill({status:503,json:{error:'Synthetic save failure'}});
  }
  return route.fulfill({json:replies[path]??{}});
 });
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');
 await page.getByRole('button',{name:'Add first subscription'}).click();
 const modal=page.getByRole('dialog',{name:'Add subscription'});
 await modal.getByLabel('Name',{exact:true}).fill('Fictional retained draft');
 await modal.getByLabel('Amount',{exact:true}).fill('19');
 await modal.getByRole('button',{name:'Save subscription'}).click();
 try{
  await expect.poll(()=>started).toBe(true);
  await traverse(page,'back');
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('button',{name:'Close',exact:true})).toBeDisabled();
  await expect.poll(()=>page.evaluate(()=>typeof history.state?.dialog)).toBe('string');
  expect(requests).toBe(1);
 }finally{release();}
 await expect(modal.getByText('Synthetic save failure')).toBeVisible();
 await expect(modal.getByLabel('Name',{exact:true})).toHaveValue('Fictional retained draft');
 await traverse(page,'back');
 await expect(modal).toHaveCount(0);
 expect(requests).toBe(1);
});

test('leaving a workspace then going Back cannot reopen the old workspace',async({page})=>{
 await sample(page);
 await nav(page,'Subscriptions');
 await nav(page,'Settings');
 await page.locator('main').getByRole('button',{name:'Exit sample',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
 await traverse(page,'back');
 await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Subscriptions',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Explore sample dashboard'}).click();
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
});

test('sheet shrinks into simulated visible viewport, keeping the focused field reachable',async({page})=>{
 await sample(page);
 await page.getByRole('button',{name:'Add subscription',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Add subscription'});
 const notes=modal.getByLabel('Notes',{exact:true});
 await notes.focus();
 await page.evaluate(()=>{
  const v=window.visualViewport!;
  Object.defineProperty(v,'height',{value:480,configurable:true});
  Object.defineProperty(v,'offsetTop',{value:0,configurable:true});
  Object.defineProperty(v,'scale',{value:1,configurable:true});
  v.dispatchEvent(new Event('resize'));
 });
 await expect.poll(()=>modal.evaluate(el=>Math.round(el.getBoundingClientRect().bottom))).toBeLessThanOrEqual(481);
 await expect.poll(()=>notes.evaluate(el=>Math.round(el.getBoundingClientRect().bottom))).toBeLessThanOrEqual(481);
 await expect(notes).toBeFocused();
 await page.evaluate(()=>{
  const v=window.visualViewport!;
  Object.defineProperty(v,'height',{value:844,configurable:true});
  v.dispatchEvent(new Event('resize'));
 });
 await expect.poll(()=>modal.evaluate(el=>Math.round(el.getBoundingClientRect().bottom))).toBeGreaterThan(800);
});
