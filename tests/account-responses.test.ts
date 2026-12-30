import {describe,it,expect} from 'vitest';
import {fromRow} from '../src/worker/db';
import {parseAccountPreferences,parseAccountSubscriptions} from '../src/shared/account-responses';
const item={id:'synthetic-id',name:'Fictional service',amount:12,currency:'INR',category:'Other',cycle:'monthly',nextDate:'2027-01-15',status:'active',notes:'',review:false};
describe('complete account data validation',()=>{
 it('accepts an explicitly empty or populated subscription response',()=>{
  expect(parseAccountSubscriptions({items:[]})).toEqual({items:[]});
  expect(parseAccountSubscriptions({items:[item]})).toEqual({items:[item]});
 });
 it.each([null,{},[],{items:null},{items:[{...item,amount:'12'}]},{items:[{...item,currency:'unknown'}]},{items:[{...item,id:''}]},{items:[item,item]}])('rejects incomplete or corrupt account response %#',value=>{
  expect(()=>parseAccountSubscriptions(value)).toThrow('Subscription data unavailable.');
 });
 it('accepts only explicit valid saved consent and lead time',()=>{
  expect(parseAccountPreferences({emailReminders:false,leadDays:3})).toEqual({emailReminders:false,leadDays:3});
  for(const malformed of [{},{leadDays:3},{emailReminders:'false',leadDays:3},{emailReminders:true,leadDays:0},null]){
   expect(()=>parseAccountPreferences(malformed)).toThrow('Reminder preferences unavailable.');
  }
 });
});

describe('stored row validation',()=>{
 const row={id:'00000000-0000-4000-8000-000000000001',name:'Fictional service',amount:'12.00',currency:'INR',category:'Other',cycle:'monthly',next_date:'2027-01-15',status:'active',notes:'',review:false};
 it('maps a well-formed PostgreSQL numeric value without changing other fields',()=>{
  expect(fromRow(row)).toMatchObject({id:row.id,amount:12,notes:'',review:false,nextDate:row.next_date});
 });
 it.each([{id:undefined},{amount:null},{amount:true},{notes:undefined},{review:'false'},{name:null}])('rejects invalid database row %#',overrides=>{
  expect(()=>fromRow({...row,...overrides})).toThrow('Invalid stored subscription');
 });
});
