import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {checkClientBudget} from './check-client-budget.mjs';

function fixture(t,entries){
 const dir=mkdtempSync(join(tmpdir(),'payfence-budget-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 mkdirSync(join(dir,'assets'));
 for(const [name,contents] of Object.entries(entries))writeFileSync(join(dir,'assets',name),contents);
 return dir;
}
const small={'index-a.js':'entry','Workspace-b.js':'workspace','index-c.css':'body{}'};
test('accepts independent entry/dashboard and CSS within gzip budgets',t=>{
 const result=checkClientBudget(fixture(t,small));
 assert.ok(result.entry>0&&result.workspace>0&&result.allJs===result.entry+result.workspace);
});
test('rejects missing separate workspace',t=>{
 assert.throws(()=>checkClientBudget(fixture(t,{'index-a.js':'entry','index-c.css':'body{}'})),/independently loaded dashboard/);
});
test('rejects an oversized initial chunk',t=>{
 assert.throws(()=>checkClientBudget(fixture(t,{...small,'index-a.js':randomBytes(110*1024)})),/entry exceeds/);
});
test('counts every lazy chunk toward total client JavaScript',t=>{
 assert.throws(()=>checkClientBudget(fixture(t,{...small,'index-a.js':randomBytes(100*1024),'Workspace-b.js':randomBytes(70*1024),'extra.js':randomBytes(15*1024)})),/allJs exceeds/);
});
test('rejects oversized CSS',t=>{
 assert.throws(()=>checkClientBudget(fixture(t,{...small,'index-c.css':randomBytes(13*1024)})),/allCss exceeds/);
});
