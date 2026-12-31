import {test,expect} from '@playwright/test';
import {type Subscription,today} from '../../src/shared/domain';

test('large mobile accounts show bounded lists without losing search or review coverage',async({page})=>{
 const items:Subscription[]=Array.from({length:125},(_,i)=>({id:`record-${i}`,name:`Fictional service ${String(i).padStart(3,'0')}`,amount:100,currency:'INR',cycle:'monthly',category:'Software',nextDate:today(),status:'active',review:true,notes:''}));
 items.push({...items[0],id:'foreign',name:'USD fixture',currency:'USD'});
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  const data:Record<string,unknown>={'/api/config':{configured:true,turnstileSiteKey:null,emailRemindersConfigured:false},'/api/session':{email:'dashboard-test@example.com'},'/api/subscriptions':{items},'/api/preferences':{emailReminders:false,leadDays:3}};
  return route.request().method()==='GET'&&path in data?route.fulfill({json:data[path]}):route.fulfill({status:400,json:{error:'Fixture only'}});
 });
 await page.setViewportSize({width:320,height:740});
 await page.goto('/');
 await expect(page.getByText('125 renewals need review')).toBeVisible();
 // Explicitly check keyboard focus color against the light mobile navigation,
 // not the dark desktop sidebar. This is a targeted contrast test, not an audit.
 await page.keyboard.press('Tab');
 const overview=page.getByRole('button',{name:'Overview',exact:true});
 await overview.focus();
 expect(await overview.evaluate(el=>{
  const style=getComputedStyle(el);if(style.outlineStyle==='none'||parseFloat(style.outlineWidth)<2)return 0;
  const color=style.outlineColor.match(/\d+/g)?.map(Number)??[];
  const bg=getComputedStyle(el.parentElement!).backgroundColor.match(/\d+/g)?.map(Number)??[];
  const lum=(rgb:number[])=>rgb.slice(0,3).map(x=>x/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[0.2126,0.7152,0.0722][i],0);
  const a=lum(color),b=lum(bg);return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
 })).toBeGreaterThanOrEqual(3);

 await page.getByRole('button',{name:'Subscriptions',exact:true}).click();
 const list=page.getByRole('list',{name:'Subscriptions'}).getByRole('listitem');
 await expect(list).toHaveCount(50);
 await expect(page.getByText('Showing 50 of 125 subscriptions')).toBeVisible();
 await page.getByRole('button',{name:'Show more subscriptions'}).click();
 await expect(list).toHaveCount(100);
 await page.getByRole('button',{name:'Show more subscriptions'}).click();
 await expect(list).toHaveCount(125);
 await expect(page.getByRole('button',{name:'Show more subscriptions'})).toHaveCount(0);
 const search=page.getByRole('textbox',{name:'Search subscriptions'});
 await search.fill('Fictional service 124');
 await expect(list).toHaveCount(1);
 await expect(list.getByText('Fictional service 124',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Clear search'}).focus();await page.keyboard.press('Enter');
 await expect(search).toBeFocused();await expect(list).toHaveCount(50);
 expect(await search.evaluate(el=>getComputedStyle(el.parentElement!).outlineStyle)).toBe('solid');
 await page.getByRole('combobox',{name:'Filter status'}).selectOption('paused');
 await expect(page.getByText('No subscriptions found')).toBeVisible();
 await page.getByRole('button',{name:'Clear filters'}).click();await expect(search).toBeFocused();await expect(list).toHaveCount(50);
 await page.getByRole('combobox',{name:'Display currency'}).selectOption('USD');
 await expect(list).toHaveCount(1);await expect(list.getByText('USD fixture')).toBeVisible();
 await page.getByRole('combobox',{name:'Display currency'}).selectOption('INR');
 await expect(list).toHaveCount(50);
 await page.getByRole('button',{name:'Renewal review',exact:true}).click();
 const confirms=page.getByRole('button',{name:'Confirm renewal',exact:true});
 await expect(confirms).toHaveCount(50);
 await page.getByRole('button',{name:'Show more renewals'}).click();await expect(confirms).toHaveCount(100);
 await page.getByRole('button',{name:'Show more renewals'}).click();await expect(confirms).toHaveCount(125);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
 expect(await confirms.first().evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(48);
});
