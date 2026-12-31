import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {assertPrivateConfig} from './deploy-staging.mjs';

const config=JSON.parse(readFileSync(new URL('../wrangler.staging.jsonc',import.meta.url),'utf8'));
test('accepts the checked-in private staging config',()=>assert.doesNotThrow(()=>assertPrivateConfig(config)));
for(const [name,change] of [
 ['production Worker',c=>c.name='payfence'],
 ['public workers.dev',c=>c.workers_dev=true],
 ['public previews',c=>c.preview_urls=true],
 ['custom domain',c=>c.routes=[{pattern:'payfence.in',custom_domain:true}]],
 ['production queue',c=>c.queues.producers[0].queue='payfence-renewals'],
 ['production dead-letter queue',c=>c.queues.consumers[0].dead_letter_queue='payfence-renewals-dead'],
 ['unexpected variables',c=>c.vars={APP_ORIGIN:'https://payfence.in'}],
 ['other assets',c=>c.assets.directory='./dist/client'],
 ['raw invocation logging',c=>c.observability.logs.invocation_logs=true]
]){
 test('refuses '+name,()=>{
  const candidate=structuredClone(config);change(candidate);
  assert.throws(()=>assertPrivateConfig(candidate),/Refusing deployment/);
 });
}
test('requires an explicit opt-in before executing any tools',()=>{
 const result=spawnSync(process.execPath,[fileURLToPath(new URL('./deploy-staging.mjs',import.meta.url))],{encoding:'utf8'});
 assert.equal(result.status,1);
 assert.match(result.stderr,/Explicit opt-in required/);
});
