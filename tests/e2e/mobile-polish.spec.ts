import {test,expect,type Page} from '@playwright/test';
import type {Subscription} from '../../src/shared/domain';

async function sample(page:Page){
 await page.setViewportSize({width:320,height:740});
 await page.goto('/');
 await page.getByRole('button',{name:'Explore sample dashboard'}).click();
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
}
test('native category chart exposes visible amounts without hover at narrow widths',async({page})=>{
 await sample(page);
 const chart=page.getByRole('list',{name:'Estimated monthly spending by category'});
 await expect(chart.getByRole('listitem')).toHaveCount(4);
 const software=chart.getByRole('listitem').filter({hasText:'Software'});
 await expect(software.getByText(/1[,.]?498/)).toBeVisible();
 const utility=chart.getByRole('listitem').filter({hasText:'Utilities'});
 await expect(utility.getByText(/799/)).toBeVisible();
 expect(await software.locator('.spend-chart-bar').evaluate(el=>parseFloat((el as HTMLElement).style.width))).toBeCloseTo(1498/2716*100,3);
 expect(await chart.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
});

test('keyboard navigation focuses headings and returns focus to modal opener',async({page})=>{
 await sample(page);
 const skip=page.getByRole('link',{name:'Skip to main content'});
 await skip.focus();await page.keyboard.press('Enter');
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeFocused();
 const nav=page.getByRole('button',{name:'Subscriptions',exact:true});
 await nav.focus();await page.keyboard.press('Enter');
 await expect(page.getByRole('heading',{name:'Subscriptions',exact:true})).toBeFocused();
 const add=page.getByRole('button',{name:'Add subscription',exact:true});
 await add.focus();await page.keyboard.press('Enter');
 await expect(page.getByRole('dialog',{name:'Add subscription'})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(add).toBeFocused();
});

test('saving a subscription prevents closing the dialog or changing submitted fields',async({page})=>{
 let started=false,release!:()=>void;
 const pending=new Promise<void>(resolve=>{release=resolve;});
 const writes:unknown[]=[];
 const records:Subscription[]=[];
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/subscriptions'&&route.request().method()==='POST'){
   writes.push(route.request().postDataJSON());started=true;await pending;
   return route.fulfill({status:503,json:{error:'Synthetic save error'}});
  }
  const responses:Record<string,unknown>={'/api/config':{configured:true,turnstileSiteKey:null,emailRemindersConfigured:false},'/api/session':{email:'fixture@example.com'},'/api/subscriptions':{items:records},'/api/preferences':{emailReminders:false,leadDays:3}};
  if(route.request().method()==='GET'&&path in responses)return route.fulfill({json:responses[path]});
  return route.fulfill({status:400,json:{error:'Unexpected fixture request'}});
 });
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');
 await page.getByRole('button',{name:'Add first subscription'}).click();
 const dialog=page.getByRole('dialog',{name:'Add subscription'});
 await dialog.getByLabel('Name',{exact:true}).fill('Fictional recurring charge');
 await dialog.getByLabel('Amount',{exact:true}).fill('19');
 await dialog.getByRole('button',{name:'Save subscription'}).click();
 try{
  await expect.poll(()=>started).toBe(true);
  await expect(dialog.getByRole('button',{name:'Close',exact:true})).toBeDisabled();
  await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeDisabled();
  await expect(dialog.getByLabel('Amount',{exact:true})).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  expect(writes).toHaveLength(1);
 }finally{release();}
 await expect(dialog.getByText('Synthetic save error')).toBeVisible();
 await expect(dialog.getByLabel('Amount',{exact:true})).toHaveValue('19');
 await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeEnabled();
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(dialog).toHaveCount(0);
});

test('an old CSV preview cannot appear after switching import modes',async({page})=>{
 await page.addInitScript(()=>{
  const original=File.prototype.text;
  File.prototype.text=function(){
   if(this.name!=='delayed.csv')return original.call(this);
   return new Promise<string>(resolve=>{
    (window as unknown as {releaseCsv:()=>void}).releaseCsv=()=>resolve('name,amount,currency,cycle,category,nextDate,status,review,notes\nOld subscription,99,INR,monthly,Other,2099-01-15,active,false,');
   });
  };
 });
 await sample(page);
 await page.getByRole('button',{name:'Import',exact:true}).click();
 await page.getByLabel('CSV file').setInputFiles({name:'delayed.csv',mimeType:'text/csv',buffer:Buffer.from('synthetic')});
 await page.waitForFunction(()=>typeof (window as unknown as {releaseCsv?:()=>void}).releaseCsv==='function');
 await page.getByRole('button',{name:'Detect from transactions'}).click();
 await page.evaluate(async()=>{
  (window as unknown as {releaseCsv:()=>void}).releaseCsv();
  await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
 });
 await expect(page.getByText('Old subscription',{exact:true})).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Review 1 candidates'})).toHaveCount(0);
 await page.getByLabel('CSV file').setInputFiles({name:'current.csv',mimeType:'text/csv',buffer:Buffer.from('date,merchant,amount,currency\n2026-09-01,Current example,199,INR\n2026-10-01,Current example,199,INR\n2026-11-01,Current example,199,INR')});
 await expect(page.getByText('Current example',{exact:true})).toBeVisible();
 await expect(page.getByText('Old subscription',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Import 1 subscriptions'}).click();
 await page.getByRole('button',{name:'Subscriptions',exact:true}).click();
 await expect(page.getByText('Current example',{exact:true})).toBeVisible();
 await expect(page.getByText('Old subscription',{exact:true})).toHaveCount(0);
});
