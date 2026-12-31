import {describe,expect,it} from 'vitest';
import {dashboardMetrics} from '../src/shared/dashboard';
import {money,type Subscription} from '../src/shared/domain';
const fixture=(id:string,patch:Partial<Subscription>={}):Subscription=>({id,name:id,amount:1200,currency:'INR',cycle:'monthly',category:'Software',nextDate:'2027-01-07',status:'active',review:false,notes:'',...patch});
describe('dashboard snapshot',()=>{
 it('keeps currencies, actual upcoming bills and monthly equivalents distinct',()=>{
  const entries=[fixture('yearly',{cycle:'yearly',nextDate:'2027-01-08'}),fixture('weekly',{amount:120,cycle:'weekly',category:'Health',nextDate:'2027-01-01'}),fixture('late',{amount:300,nextDate:'2026-12-31'}),fixture('flagged',{amount:20,category:'Other',review:true,nextDate:'2027-02-01'}),fixture('paused',{status:'paused'}),fixture('cancelled',{status:'cancelled'}),fixture('USD',{currency:'USD',amount:99})];
  const snapshot=dashboardMetrics(entries,'INR','2027-01-01');
  expect(snapshot.selected).toHaveLength(6);expect(snapshot.active).toHaveLength(4);
  expect(snapshot.monthly).toBeCloseTo(940);expect(snapshot.dueAmount).toBe(1320);
  expect(snapshot.soon.map(x=>x.id)).toEqual(['weekly','yearly']);
  expect(snapshot.reviews.map(x=>x.id)).toEqual(['late','weekly','yearly','flagged']);
  expect(snapshot.grouped.map(x=>x.category)).toEqual(['Health','Software','Other']);
  expect(entries.map(x=>x.id)).toEqual(['yearly','weekly','late','flagged','paused','cancelled','USD']);
  expect(dashboardMetrics(entries,'USD','2027-01-01').monthly).toBe(99);
 });
 it('recalculates inclusive day boundaries and empty currencies',()=>{
  const entries=[fixture('today',{nextDate:'2027-01-01'}),fixture('eight',{nextDate:'2027-01-09'})];
  expect(dashboardMetrics(entries,'INR','2027-01-01').soon.map(x=>x.id)).toEqual(['today']);
  expect(dashboardMetrics(entries,'INR','2027-01-02').soon.map(x=>x.id)).toEqual(['eight']);
  expect(dashboardMetrics(entries,'JPY','2027-01-01')).toEqual({selected:[],active:[],soon:[],reviews:[],monthly:0,dueAmount:0,grouped:[]});
 });
 it('preserves existing locale-specific monetary representation across repeated calls',()=>{
  for(const currency of ['INR','USD','JPY'] as const){
   const expected=new Intl.NumberFormat(undefined,{style:'currency',currency,maximumFractionDigits:currency==='JPY'?0:2});
   for(const amount of [0,99.9,1234567.89])expect(money(amount,currency)).toBe(expected.format(amount));
  }
 });
});
