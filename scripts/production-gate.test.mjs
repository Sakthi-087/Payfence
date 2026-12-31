import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {assertProductionConfig,assertPrivacyLogs,scrubGeneratedSecrets,checkMode} from './production-gate.mjs';

const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
test('production is private until a reviewed custom-domain release',()=>assert.doesNotThrow(()=>assertProductionConfig(config)));
for(const [name,change] of [
 ['public workers.dev',c=>c.workers_dev=true],
 ['preview URLs',c=>c.preview_urls=true],
 ['custom domain',c=>c.routes=[{pattern:'payfence.in',custom_domain:true}]],
 ['staging worker',c=>c.name='payfence-staging'],
 ['staging queue',c=>c.queues.producers[0].queue='payfence-staging-renewals'],
 ['missing DLQ',c=>delete c.queues.consumers[0].dead_letter_queue],
 ['plain variables',c=>c.vars={BREVO_API_KEY:'not-a-real-key'}],
 ['API routed around Worker',c=>c.assets.run_worker_first=[]],
 ['unredacted query strings',c=>c.observability.redact_query_string=false],
 ['invocation logging',c=>c.observability.logs.invocation_logs=true],
 ['traces',c=>c.observability.traces.enabled=true],
 ['external log export',c=>c.observability.logs.destinations=['unexpected']],
 ['tail consumer',c=>c.tail_consumers=[{service:'unexpected'}]],
 ['extra database binding',c=>c.d1_databases=[{binding:'OTHER',database_id:'synthetic'}]]
]){
 test('refuses '+name,()=>{
  const candidate=structuredClone(config);change(candidate);
  assert.throws(()=>assertProductionConfig(candidate),/Refusing/);
 });
}
test('staging also has private observability',()=>{
 const staging=JSON.parse(readFileSync(new URL('../wrangler.staging.jsonc',import.meta.url),'utf8'));
 assert.doesNotThrow(()=>assertPrivacyLogs(staging));
});
test('only dry-run is accepted; even extra flags or opt-ins cannot deploy',()=>{
 assert.equal(checkMode(['--dry-run']),'dry-run');
 for(const args of [[],['--deploy'],['--deploy','--yes'],['--dry-run','--remote']])assert.throws(()=>checkMode(args),/locked/);
 const r=spawnSync(process.execPath,[fileURLToPath(new URL('./production-gate.mjs',import.meta.url)),'--deploy'],{encoding:'utf8'});
 assert.equal(r.status,1);assert.match(r.stderr,/Production deployment is locked/);
 assert.equal(r.stdout,'');
});
test('generated dev secrets removed, original retained, and client copy fails closed',()=>{
 const root=mkdtempSync(join(tmpdir(),'pf-prod-'));
 try{
  const worker=join(root,'worker'),assets=join(root,'assets');
  mkdirSync(worker);mkdirSync(assets);
  for(const dir of [root,worker])writeFileSync(join(dir,'.dev.vars'),'SYNTHETIC=example');
  writeFileSync(join(worker,'.env.local'),'SYNTHETIC=example');
  writeFileSync(join(worker,'index.js'),'export default {}');
  scrubGeneratedSecrets(worker,assets);
  assert.equal(existsSync(join(root,'.dev.vars')),true);
  assert.equal(existsSync(join(worker,'.dev.vars')),false);
  assert.equal(existsSync(join(worker,'.env.local')),false);
  assert.equal(existsSync(join(worker,'index.js')),true);
  writeFileSync(join(assets,'.env'),'SYNTHETIC=example');
  assert.throws(()=>scrubGeneratedSecrets(worker,assets),/potential local credentials/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
