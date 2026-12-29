import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hostedTarget,assertEmptyProject} from './hosted-smoke.mjs';
const origin='https://payfence-staging.example.workers.dev',ref='abcdefghijklmnopqrst';
const args=['--confirm-hosted-staging',origin,ref];
test('only explicit staging URL and project allowed',()=>{
 assert.deepEqual(hostedTarget(args),{origin,ref});
 for(const bad of [[],['--confirm-hosted-staging','https://payfence.in',ref],['--confirm-hosted-staging',origin+'/',ref],['--confirm-hosted-staging','https://test-payfence-staging.example.workers.dev',ref],['--confirm-hosted-staging',origin,'production'],[...args,'extra']])assert.throws(()=>hostedTarget(bad),/Usage:/);
});
function database({count=0,users=[],error=null}={}){
 return {from:()=>({select:async()=>({count,error})}),auth:{admin:{listUsers:async()=>({data:{users},error})}}};
}
test('empty-project guard permits only an empty schema and Auth user list',async()=>{
 await assertEmptyProject(database());
 for(const bad of [database({count:1}),database({users:[{id:'fixture'}]}),database({error:new Error('provider error')}),database({count:null})])await assert.rejects(()=>assertEmptyProject(bad),/must be empty/);
});
