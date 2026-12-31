import {describe,expect,it} from 'vitest';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const script=resolve('scripts/staging-smoke.mjs');
function run(env:Record<string,string>){
 const e={...process.env};
 for(const k of ['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SERVICE_ROLE_KEY','PAYFENCE_STAGING_REF','PAYFENCE_RUN_STAGING_SMOKE'])delete e[k];
 return spawnSync(process.execPath,[script],{encoding:'utf8',env:{...e,...env}});
}
describe('live staging safety gate (no network)',()=>{
 it('requires explicit opt-in',()=>{
  const result=run({});
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Explicit staging opt-in required');
 });
 it('rejects a project different from the confirmed staging project',()=>{
  const result=run({PAYFENCE_RUN_STAGING_SMOKE:'YES',PAYFENCE_STAGING_REF:'abcdefghijklmnopqrst',SUPABASE_URL:'https://different.supabase.co',SUPABASE_PUBLISHABLE_KEY:'not-a-real-key',SUPABASE_SERVICE_ROLE_KEY:'not-a-real-secret'});
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('must exactly match');
  expect(result.stderr).not.toContain('not-a-real-secret');
 });
 it('rejects identical public and secret keys',()=>{
  const result=run({PAYFENCE_RUN_STAGING_SMOKE:'YES',PAYFENCE_STAGING_REF:'abcdefghijklmnopqrst',SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',SUPABASE_PUBLISHABLE_KEY:'same-key',SUPABASE_SERVICE_ROLE_KEY:'same-key'});
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Distinct staging publishable');
 });
});
