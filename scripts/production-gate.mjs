// Local-only readiness check. Until a separately reviewed launch procedure exists,
// npm run deploy must not build, upload, provision, or modify any cloud resource.
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync,rmSync} from 'node:fs';
import {dirname,resolve,basename} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const builtPath='dist/payfence/wrangler.json';
const fail=()=>{throw Error('Refusing production check: unexpected public routing, bindings, secrets or observability configuration.');};
const exact=(actual,expected)=>JSON.stringify(actual)===JSON.stringify(expected);

export function assertPrivacyLogs(c){
 const o=c.observability;
 if(o?.enabled!==true||o.redact_query_string!==true||o.logs?.enabled!==true||
  o.logs.invocation_logs!==false||o.logs.head_sampling_rate!==1||o.logs.destinations?.length||
  o.traces?.enabled!==false||o.traces.destinations?.length||c.logpush||c.tail_consumers?.length||c.streaming_tail_consumers?.length||c.logfwdr?.bindings?.length){
  throw Error('Refusing deployment: privacy-preserving observability configuration required.');
 }
}
const extraBindings=['kv_namespaces','d1_databases','r2_buckets','services','workflows','migrations','vectorize','ai_search_namespaces','ai_search','dispatch_namespaces','hyperdrive','pipelines','connect','send_email','analytics_engine_datasets','secrets_store_secrets','artifacts','agent_memory','k2','flagship','realtimekit','worker_loaders','ratelimits','vpc_services','vpc_networks','oidc_tokens','federated_credentials','mtls_certificates','unsafe','browser','ai','images','containers'];
const hasExtraBinding=c=>c.durable_objects?.bindings?.length||extraBindings.some(key=>{
 const value=c[key];return value!==undefined&&value!==null&&(typeof value!=='object'||Object.keys(value).length>0);
});
export function assertProductionConfig(c,built=false){
 const p=c.queues?.producers, q=c.queues?.consumers;
 if(c.name!=='payfence'||c.workers_dev!==false||c.preview_urls!==false||
  c.route||c.routes?.length||c.env&&Object.keys(c.env).length||c.vars&&Object.keys(c.vars).length||hasExtraBinding(c)||
  c.assets?.directory?.replaceAll('\\','/')!==(built?'../client':'./dist/client')||
  c.assets?.binding!=='ASSETS'||c.assets.not_found_handling!=='single-page-application'||
  !exact(c.assets.run_worker_first,['/api/*'])||
  p?.length!==1||p[0].binding!=='RENEWALS'||p[0].queue!=='payfence-renewals'||
  q?.length!==1||q[0].queue!=='payfence-renewals'||q[0].dead_letter_queue!=='payfence-renewals-dead'||
  q[0].max_retries!==3||q[0].max_batch_size!==10||
  !exact(c.triggers?.crons,['*/15 * * * *']))fail();
 assertPrivacyLogs(c);
}
export function checkMode(args){
 if(!exact(args,['--dry-run']))throw Error('Production deployment is locked. Complete the launch checklist and a reviewed release before unlocking. Use npm run check:production for the local-only dry run.');
 return 'dry-run';
}
const credentialFile=name=>/^\.(?:env|dev\.vars)(?:\.|$)/i.test(basename(name));
export function scrubGeneratedSecrets(workerDir,assetDir){
 // Only generated files in the build directories. Never remove local originals.
 for(const name of readdirSync(workerDir,{recursive:true})){
  if(credentialFile(name))rmSync(resolve(workerDir,name),{force:true});
 }
 if(readdirSync(assetDir,{recursive:true}).some(credentialFile))throw Error('Refusing production check: potential local credentials in client assets.');
}
function run(script,args){
 const r=spawnSync(process.execPath,[resolve(root,script),...args],{
  cwd:root,stdio:'inherit',env:{...process.env,WRANGLER_SEND_METRICS:'false',NO_COLOR:'1'}
 });
 if(r.error||r.status!==0)throw Error('Local production check failed. No remote deployment attempted.');
}
function main(){
 checkMode(process.argv.slice(2));
 assertProductionConfig(JSON.parse(readFileSync(resolve(root,'wrangler.jsonc'),'utf8')));
 run('node_modules/typescript/bin/tsc',['--noEmit']);
 run('node_modules/vite/bin/vite.js',['build']);
 assertProductionConfig(JSON.parse(readFileSync(resolve(root,builtPath),'utf8')),true);
 scrubGeneratedSecrets(resolve(root,dirname(builtPath)),resolve(root,'dist/client'));
 run('node_modules/wrangler/bin/wrangler.js',['deploy','--config',builtPath,'--dry-run','--outdir','dist/production-dry-run']);
 console.log('PASS Production build and private routing validated. No production resources created, secrets uploaded or traffic changed.');
 console.log('Public launch remains locked.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{main();}catch(e){console.error(e.message);process.exitCode=1;}
}
