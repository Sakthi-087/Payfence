import {test,expect} from '@playwright/test';

// Account-mode layout regression using synthetic UI responses only; no provider
// account, tokens, email or payment data. Sample mode hides the account address.
const email='payfence-hosted-a-0123456789abcdef0123456789abcdef@example.com';
test('signed-in Settings wraps a long account email at narrow viewports',async({page})=>{
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  const responses:Record<string,unknown>={
   '/api/config':{configured:true,turnstileSiteKey:null},
   '/api/session':{email},
   '/api/subscriptions':{items:[]},
   '/api/preferences':{emailReminders:false,leadDays:3}
  };
  if(route.request().method()!=='GET'||!(path in responses)){
   await route.fulfill({status:401,json:{error:'Mocked layout test only'}});return;
  }
  await route.fulfill({status:200,json:responses[path]});
 });
 await page.setViewportSize({width:320,height:844});
 await page.goto('/');
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 const identity=page.locator('main').getByText(email,{exact:true});
 await expect(identity).toBeVisible();
 for(const width of [320,390,768,1280]){
  await page.setViewportSize({width,height:844});
  const sizes=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:innerWidth}));
  expect(sizes.scroll,'signed-in Settings at '+width+'px').toBeLessThanOrEqual(sizes.viewport+1);
  expect(await identity.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'full address wraps in its own element').toBe(true);
 }
});
