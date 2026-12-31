import {test,expect} from '@playwright/test';
import type {Subscription} from '../../src/shared/domain';

// Mirror the hosted scenario: a signed-in user creates a subscription at
// 390px, then navigates all four pages at progressively wider viewports.
// Mock only the API; do not connect to or mutate a real account.
const email='payfence-hosted-a-88888888888888888888888888888888@example.com';
test.use({launchOptions:{
 ...(process.env.PAYFENCE_CHROMIUM_PATH?{executablePath:process.env.PAYFENCE_CHROMIUM_PATH}:{}),
 ignoreDefaultArgs:['--hide-scrollbars']
}});
for(const classicScrollbar of [false,true]){
 test('signed-in mobile layout after subscription creation'+(classicScrollbar?' with classic scrollbar':''),async({page})=>{
  let items:Subscription[]=[];
  await page.route('**/api/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/api/subscriptions'&&route.request().method()==='POST'){
    const item:Subscription={...route.request().postDataJSON(),id:'synthetic-subscription'};
    items=[item];
    await route.fulfill({status:201,json:{item}});return;
   }
   const responses:Record<string,unknown>={
    '/api/config':{configured:true,turnstileSiteKey:null,emailRemindersConfigured:false},
    '/api/session':{email},
    '/api/subscriptions':{items},
    '/api/preferences':{emailReminders:false,leadDays:3}
   };
   if(route.request().method()!=='GET'||!(path in responses)){
    await route.fulfill({status:401,json:{error:'Mocked layout test only'}});return;
   }
   await route.fulfill({status:200,json:responses[path]});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
  if(classicScrollbar)await page.addStyleTag({content:'html::-webkit-scrollbar{width:17px;height:17px}'});
  await page.getByRole('button',{name:'Add subscription'}).click();
  await page.getByLabel('Name',{exact:true}).fill('Hosted test 12345678');
  await page.getByLabel('Amount',{exact:true}).fill('199');
  await page.getByLabel('Renewal date',{exact:true}).fill('2099-01-15');
  await page.getByLabel('Flag for review').check();
  await page.getByRole('button',{name:'Save subscription'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Subscriptions',exact:true}).click();
  await expect(page.getByText('Hosted test 12345678',{exact:true})).toBeVisible();
  for(const width of [320,390,768,1280]){
   await page.setViewportSize({width,height:844});
   for(const name of ['Overview','Subscriptions','Renewal review','Settings']){
    await page.getByRole('button',{name,exact:true}).click();
    await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
    if(name==='Settings'){
     const identity=page.locator('main').getByText(email,{exact:true});
     await expect(identity).toBeVisible();
     expect(await identity.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'full account address wraps rather than clipping').toBe(true);
    }
    const sizes=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:innerWidth,client:document.documentElement.clientWidth}));
    expect(sizes.scroll,name+' at '+width+'px').toBeLessThanOrEqual(sizes.client+1);
    if(width<=760){
     await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
     expect(await page.getByRole('navigation',{name:'Main navigation'}).evaluate(el=>{const r=el.getBoundingClientRect();return r.bottom<=innerHeight+1&&r.top>=0;})).toBe(true);
    }
   }
  }
 });
}
