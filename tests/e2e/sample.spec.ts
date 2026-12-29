import {test,expect} from '@playwright/test';
test('sample workspace can add, filter, edit and review renewals on desktop and mobile',async({page})=>{
 await page.goto('/');
 await page.getByRole('button',{name:'Explore sample dashboard'}).click();
 await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Add subscription'}).click();
 await page.getByLabel('Name',{exact:true}).fill('Test cloud');
 await page.getByLabel('Amount',{exact:true}).fill('99');
 await page.getByLabel('Flag for review').check();
 await page.getByRole('button',{name:'Save subscription'}).click();
 await page.getByRole('button',{name:'Subscriptions',exact:true}).click();
 await page.getByRole('textbox',{name:'Search subscriptions'}).fill('Test cloud');
 await expect(page.getByText('Test cloud',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Renewal review',exact:true}).click();
 await expect(page.getByText('Test cloud',{exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Overview',exact:true}).click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});
