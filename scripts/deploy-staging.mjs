// Bootstrap only. This command never opens a route or uploads application secrets.
// Run from the repository with the official Wrangler CLI already authenticated.
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync, rmSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertPrivacyLogs} from './production-gate.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const configPath='dist/staging/payfence_staging/wrangler.json';
const worker='payfence-staging';
const mainQueue='payfence-staging-renewals';
const deadQueue='payfence-staging-renewals-dead';

export function assertPrivateConfig(c, built=false){
  const p=c.queues?.producers, q=c.queues?.consumers;
  if(c.name!==worker||c.workers_dev!==false||c.preview_urls!==false||
      c.route||c.routes?.length||c.vars&&Object.keys(c.vars).length||
      c.env&&Object.keys(c.env).length||
      p?.length!==1||p[0].binding!=='RENEWALS'||p[0].queue!==mainQueue||
      q?.length!==1||q[0].queue!==mainQueue||q[0].dead_letter_queue!==deadQueue||
      c.assets?.directory?.replaceAll('\\','/')!==(built?'../client':'./dist/staging/client')||
      c.assets?.binding!=='ASSETS'){
    throw Error('Refusing deployment: expected only the private PayFence staging Worker, assets and queues.');
  }
  assertPrivacyLogs(c);
}

function nodeCommand(script,args,{capture=false}={}){
  const r=spawnSync(process.execPath,[resolve(root,script),...args],{
    cwd:root, encoding:'utf8', stdio:capture?['ignore','pipe','pipe']:'inherit',
    env:{...process.env,WRANGLER_SEND_METRICS:'false',NO_COLOR:'1'}
  });
  if(r.error)throw Error('Could not start local deployment tool: '+r.error.message);
  return r;
}
function mustRun(script,args){
  if(nodeCommand(script,args).status!==0)throw Error('Command failed: '+args.join(' '));
}
function wrangler(args,capture=false){
  return nodeCommand('node_modules/wrangler/bin/wrangler.js',[...args,'--config',configPath],{capture});
}
function mustWrangler(args){
  if(wrangler(args).status!==0)throw Error('Wrangler command failed: '+args.join(' '));
}
function ensureQueue(name){
  const info=wrangler(['queues','info',name],true);
  const output=(info.stdout||'')+'\n'+(info.stderr||'');
  if(info.status===0){
    if(!output.includes('Queue Name: '+name+'\n')&&!output.includes('Queue Name: '+name+'\r\n'))throw Error('Unexpected queue identity; stopped.');
    console.log('Using existing staging queue: '+name);
    return;
  }
  if(!output.includes('Queue "'+name+'" does not exist.')){
    console.error(output);
    throw Error('Queue lookup failed; no queue will be created after an ambiguous error.');
  }
  mustWrangler(['queues','create',name]);
}
function main(){
  if(process.argv.slice(2).join(' ')!=='--confirm-private-staging')throw Error('Explicit opt-in required: npm run deploy:staging -- --confirm-private-staging');
  // Source config is strict JSON despite its .jsonc extension.
  assertPrivateConfig(JSON.parse(readFileSync(resolve(root,'wrangler.staging.jsonc'),'utf8')));
  mustRun('node_modules/typescript/bin/tsc',['--noEmit']);
  mustRun('node_modules/vite/bin/vite.js',['build','--config','vite.staging.config.ts']);
  assertPrivateConfig(JSON.parse(readFileSync(resolve(root,configPath),'utf8')),true);
  // Vite copies local dev variables to the built Worker directory for local
  // simulation. Remove the generated copies before the upload; originals stay.
  const workerDir=dirname(resolve(root,configPath));
  for(const filename of ['.dev.vars','.env']){
    const path=resolve(workerDir,filename);
    if(existsSync(path))rmSync(path);
  }
  mustWrangler(['deploy','--dry-run','--outdir','dist/staging/dry-run']);
  mustWrangler(['whoami']);
  ensureQueue(deadQueue);
  ensureQueue(mainQueue);
  mustWrangler(['deploy','--strict']);
  console.log('Private staging Worker deployed. No application secrets uploaded. Keep public routes disabled until Access is configured.');
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{main();}catch(e){console.error(e.message);process.exitCode=1;}
}
