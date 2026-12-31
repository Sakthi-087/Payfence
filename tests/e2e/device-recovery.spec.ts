import {test,expect,type Page} from '@playwright/test';
import type {Subscription} from '../../src/shared/domain';
const config={configured:true,turnstileSiteKey:null,emailRemindersConfigured:false};
const fixture:Subscription={id:'synthetic',name:'Fictional subscription',amount:50,currency:'INR',cycle:'monthly',category:'Other',nextDate:'2027-01-04',status:'active',review:false,notes:''};
async function foreground(page:Page,visible:boolean){
 await page.evaluate(visible=>{
  Object.defineProperty(document,'visibilityState',{configurable:true,value:visible?'visible':'hidden'});
  document.dispatchEvent(new Event('visibilitychange'));
 },visible);
}

test('returning after a network failure rechecks the session first and keeps unsent drafts',async({page,context})=>{
 let sessions=0,reads=0,writes=0,fail=false;
 const order:string[]=[];
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(route.request().method()!=='GET'){writes++;return route.fulfill({status:400,json:{error:'Unexpected write'}});}
  if(path==='/api/session'){sessions++;order.push('session');return route.fulfill(fail?{status:503,json:{error:'Synthetic outage'}}:{json:{email:'fixture@example.com'}});}
  if(path==='/api/subscriptions'){reads++;order.push('subscriptions');return route.fulfill({json:{items:[]}});}
  return route.fulfill({json:path==='/api/config'?config:{emailReminders:false,leadDays:3}});
 });
 await page.setViewportSize({width:390,height:844});await page.goto('/');
 await page.getByRole('button',{name:'Add first subscription'}).click();
 const modal=page.getByRole('dialog',{name:'Add subscription'});
 const save=modal.getByRole('button',{name:'Save subscription'});
 await modal.getByLabel('Name',{exact:true}).fill('Unsent draft');await modal.getByLabel('Amount',{exact:true}).fill('19');
 await context.setOffline(true);await expect(save).toBeDisabled();
 fail=true;await context.setOffline(false);
 await expect(modal.getByRole('button',{name:'Retry account check'})).toBeVisible();
 await expect(save).toBeDisabled();expect(reads).toBe(1);expect(sessions).toBe(2);
 expect(order).toEqual(['session','subscriptions','session']);
 fail=false;await modal.getByRole('button',{name:'Retry account check'}).click();
 await expect(save).toBeEnabled();await expect(modal.getByLabel('Name',{exact:true})).toHaveValue('Unsent draft');
 expect(order).toEqual(['session','subscriptions','session','session','subscriptions']);expect(writes).toBe(0);
 await modal.getByRole('button',{name:'Cancel',exact:true}).click();
});

test('a backgrounded edit cannot overwrite a record that changed while away',async({page})=>{
 let item={...fixture},writes=0;
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(route.request().method()!=='GET'){writes++;return route.fulfill({status:400,json:{error:'Unexpected write'}});}
  const replies:Record<string,unknown>={'/api/config':config,'/api/session':{email:'fixture@example.com'},'/api/subscriptions':{items:[item]},'/api/preferences':{emailReminders:false,leadDays:3}};
  return route.fulfill({json:replies[path]??{}});
 });
 await page.goto('/');await page.getByRole('button',{name:'Edit Fictional subscription'}).click();
 const modal=page.getByRole('dialog',{name:'Edit subscription'}),save=modal.getByRole('button',{name:'Save subscription'});
 await modal.getByLabel('Amount',{exact:true}).fill('51');await foreground(page,false);await expect(save).toBeDisabled();
 item={...item,amount:75};await foreground(page,true);
 await expect(modal.getByRole('button',{name:'Retry account check'})).toBeVisible();
 await expect(save).toBeDisabled();await expect(modal.getByLabel('Amount',{exact:true})).toHaveValue('51');
 await modal.getByRole('button',{name:'Cancel',exact:true}).click();
 await page.getByRole('button',{name:'Edit Fictional subscription'}).click();
 await expect(modal.getByLabel('Amount',{exact:true})).toHaveValue('75');expect(writes).toBe(0);
});

test('an interrupted successful write is reconciled by reading, never silently resubmitted',async({page})=>{
 let items:Subscription[]=[],writes=0;
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/subscriptions'&&route.request().method()==='POST'){
   writes++;items=[{...route.request().postDataJSON(),id:'fictional-committed'}];return route.abort('failed');
  }
  const replies:Record<string,unknown>={'/api/config':config,'/api/session':{email:'fixture@example.com'},'/api/subscriptions':{items},'/api/preferences':{emailReminders:false,leadDays:3}};
  return route.fulfill({json:replies[path]??{}});
 });
 await page.goto('/');await page.getByRole('button',{name:'Add first subscription'}).click();
 const modal=page.getByRole('dialog',{name:'Add subscription'}),save=modal.getByRole('button',{name:'Save subscription'});
 await modal.getByLabel('Name',{exact:true}).fill('Uncertain charge');await modal.getByLabel('Amount',{exact:true}).fill('10');await save.click();
 await expect(modal.getByRole('alert')).toContainText('result could not be confirmed');
 await expect(save).toBeDisabled();
 await modal.getByRole('button',{name:'Cancel',exact:true}).click();
 await page.getByRole('button',{name:'Subscriptions',exact:true}).click();
 const rows=page.getByRole('list',{name:'Subscriptions'}).getByRole('listitem');
 await expect(rows).toHaveCount(1);await expect(rows.getByText('Uncertain charge',{exact:true})).toBeVisible();expect(writes).toBe(1);
});

test('an expired session on foreground clears the old workspace and its draft',async({page})=>{
 let signedIn=true,refreshes=0,writes=0;
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/config')return route.fulfill({json:config});
  if(path==='/api/auth/refresh'){refreshes++;return route.fulfill({status:401,json:{error:'Expired'}});}
  if(route.request().method()!=='GET'){writes++;return route.fulfill({status:400,json:{error:'Unexpected write'}});}
  if(!signedIn)return route.fulfill({status:401,json:{error:'Sign in to continue'}});
  const replies:Record<string,unknown>={'/api/session':{email:'fixture@example.com'},'/api/subscriptions':{items:[fixture]},'/api/preferences':{emailReminders:false,leadDays:3}};
  return route.fulfill({json:replies[path]??{}});
 });
 await page.goto('/');await page.getByRole('button',{name:'Edit Fictional subscription'}).click();
 await page.getByRole('dialog').getByLabel('Name',{exact:true}).fill('Private unsent text');
 await foreground(page,false);signedIn=false;await foreground(page,true);
 await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
 await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByText('Fictional subscription',{exact:true})).toHaveCount(0);
 expect(refreshes).toBeGreaterThanOrEqual(1);expect(writes).toBe(0);
});
