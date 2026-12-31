import {test,expect} from '@playwright/test';

async function enterSample(page:import('@playwright/test').Page){
 await page.goto('/');
 await page.getByRole('button',{name:'Explore sample dashboard'}).click();
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>window.scrollY)).toBe(0);
}

for(const width of [320,390,768,1280]){
 test(`layout stays within viewport at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});
  await enterSample(page);
  for(const name of ['Overview','Subscriptions','Renewal review','Settings']){
   await page.getByRole('button',{name,exact:true}).click();
   await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   if(width<=760){
    await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
    expect(await page.getByRole('navigation',{name:'Main navigation'}).evaluate(el=>{const r=el.getBoundingClientRect();return r.bottom<=innerHeight+1&&r.top>=0;})).toBe(true);
   }
  }
 });
}

test('mobile tracker can add, filter, edit, review, and delete a renewal',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await enterSample(page);
 await page.getByRole('button',{name:'Add subscription'}).click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await page.getByLabel('Name',{exact:true}).fill('Test cloud');
 await page.getByLabel('Amount',{exact:true}).fill('99');
 await page.getByLabel('Flag for review').check();
 await page.getByRole('button',{name:'Save subscription'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.getByRole('button',{name:'Subscriptions',exact:true}).click();
 await page.getByRole('textbox',{name:'Search subscriptions'}).fill('Test cloud');
 const item=page.getByRole('list',{name:'Subscriptions'}).getByRole('listitem');
 await expect(item).toHaveCount(1);
 await expect(item.getByText('Test cloud',{exact:true})).toBeVisible();
 await item.getByRole('button',{name:'Edit Test cloud'}).click();
 await page.getByLabel('Amount',{exact:true}).fill('149');
 await page.getByRole('button',{name:'Save subscription'}).click();
 await expect(item.getByText(/149/)).toBeVisible();
 await page.getByRole('button',{name:'Renewal review',exact:true}).click();
 await expect(page.getByText('Test cloud',{exact:true})).toBeVisible();
 const review=page.locator('.card > div').filter({hasText:'Test cloud'}).filter({has:page.getByRole('button',{name:'Confirm renewal'})});
 await review.getByRole('button',{name:'Confirm renewal'}).click();
 await page.getByRole('dialog',{name:'Confirm renewal'}).getByRole('button',{name:'Confirm renewal'}).click();
 await expect(page.getByText('Test cloud',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Subscriptions',exact:true}).click();
 await item.getByRole('button',{name:'Edit Test cloud'}).click();
 await page.getByRole('button',{name:'Delete',exact:true}).click();
 await page.getByRole('button',{name:'Remove subscription',exact:true}).click();
 await expect(page.getByText('No subscriptions found')).toBeVisible();
});

test('mobile CSV import previews and confirms without account writes',async({page})=>{
 await page.setViewportSize({width:320,height:740});
 const unexpected:string[]=[];
 page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/')&&r.method()!=='GET')unexpected.push(r.url());});
 await enterSample(page);
 await page.getByRole('button',{name:'Import',exact:true}).click();
 await page.getByLabel('CSV file').setInputFiles({
  name:'sample.csv',mimeType:'text/csv',
  buffer:Buffer.from('name,amount,currency,cycle,category,nextDate,status,review,notes\nImported service,399,INR,monthly,Other,2027-01-15,active,false,')
 });
 await expect(page.getByText('Review 1 candidates')).toBeVisible();
 expect(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await page.getByRole('button',{name:'Import 1 subscriptions'}).click();
 await page.getByRole('button',{name:'Subscriptions',exact:true}).click();
 await expect(page.getByText('Imported service',{exact:true})).toBeVisible();
 expect(unexpected).toEqual([]);
});

test('home screen metadata and all declared icons are available',async({page,request})=>{
 await page.goto('/');
 const href=await page.locator('link[rel=manifest]').getAttribute('href');
 expect(href).toBe('/manifest.webmanifest');
 // Access-protected manifests need same-origin authentication cookies.
 await expect(page.locator('link[rel=manifest]')).toHaveAttribute('crossorigin','use-credentials');
 const response=await request.get(href!);
 expect(response.ok()).toBe(true);
 const manifest=await response.json();
 expect(manifest.display).toBe('standalone');
 expect(manifest.start_url).toBe('/');
 for(const icon of manifest.icons){
  const result=await request.get(icon.src);
  expect(result.ok()).toBe(true);
  expect(result.headers()['content-type']).toContain('image/png');
  const png=await result.body();
  expect(png.subarray(1,4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16)+'x'+png.readUInt32BE(20)).toBe(icon.sizes);
 }
});
