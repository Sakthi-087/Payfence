import {describe,expect,it} from 'vitest';
import {readWorkspaceEntry} from '../src/workspace-navigation';
import {dialogViewport} from '../src/dialog-viewport';

describe('workspace history boundary',()=>{
 it('accepts only recognized tabs in the active workspace',()=>{
  expect(readWorkspaceEntry({payfenceScope:'current',page:'Settings'},'current')).toEqual({payfenceScope:'current',page:'Settings'});
  expect(readWorkspaceEntry({payfenceScope:'previous',page:'Settings'},'current')).toBeNull();
  expect(readWorkspaceEntry({payfenceScope:'current',page:'account/export'},'current')).toBeNull();
  expect(readWorkspaceEntry(null,'current')).toBeNull();
 });
 it('never copies private, route or form fields into parsed history state',()=>{
  expect(readWorkspaceEntry({payfenceScope:'current',page:'Subscriptions',dialog:'opaque',email:'test@example.com',id:'subscription',password:'fake'},'current')).toEqual({payfenceScope:'current',page:'Subscriptions',dialog:'opaque'});
  expect(readWorkspaceEntry({payfenceScope:'current',page:'Overview',dialog:{id:'bad'}},'current')).toEqual({payfenceScope:'current',page:'Overview'});
 });
});

describe('mobile sheet visible viewport geometry',()=>{
 it('returns a keyboard offset without modifying the layout viewport',()=>{
  expect(dialogViewport(844,{height:480,offsetTop:0,scale:1})).toEqual({height:480,bottom:364});
  expect(dialogViewport(844,{height:480,offsetTop:80,scale:1})).toEqual({height:480,bottom:284});
 });
 it('also works if the OS resizes the layout viewport',()=>{
  expect(dialogViewport(480,{height:480,offsetTop:0,scale:1})).toEqual({height:480,bottom:0});
  expect(dialogViewport(844,{height:900,offsetTop:0,scale:1})).toEqual({height:844,bottom:0});
 });
 it('leaves unsupported or pinch-zoomed viewports alone',()=>{
  expect(dialogViewport(844,null)).toBeNull();
  expect(dialogViewport(844,{height:400,offsetTop:0,scale:2})).toBeNull();
  expect(dialogViewport(844,{height:0,offsetTop:0,scale:1})).toBeNull();
  expect(dialogViewport(844,{height:400,offsetTop:0,scale:NaN})).toBeNull();
 });
});
