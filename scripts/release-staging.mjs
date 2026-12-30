// Release code/assets to the existing protected staging Worker only.
// Unlike bootstrap deployment, this never deploys triggers, routes or secrets.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync,rmSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import {assertPrivateConfig} from './deploy-staging.mjs';
import {parseTarget,selectSecrets,verifyAccess} from './configure-staging.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const configPath='dist/staging/payfence_staging/wrangler.json';

export function releaseTarget(args){
  if(args.length!==4||args[0]!=='--confirm-staging-release')throw Error('Usage: npm run release:staging -- --confirm-staging-release STAGING_WORKER_ORIGIN STAGING_PROJECT_REF CLOUDFLARE_ACCOUNT_ID');
  return parseTarget(['--confirm-staging',...args.slice(1)]);
}
export function requireInstalledSecrets(names){
  const required=['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SERVICE_ROLE_KEY','APP_ORIGIN'];
  const allowed=[...required,'TURNSTILE_SITE_KEY','RENEWAL_DELIVERY_PAUSED'];
  if(!Array.isArray(names)||names.some(x=>!allowed.includes(x?.name))||new Set(names.map(x=>x.name)).size!==names.length||!required.every(k=>names.some(x=>x.name===k)))throw Error('Expected all four staging secrets and optionally a Turnstile site key or delivery pause control; refusing unexpected credentials (including email).');
  return names.map(x=>x.name).sort();
}
export function versionCommands(tag){
  if(!/^pf-stage-[0-9]+-[a-f0-9]{8}$/.test(tag))throw Error('Invalid unique staging version tag.');
  return {
    dry:['versions','upload','--dry-run','--outdir','dist/staging/dry-run'],
    upload:['versions','upload','--keep-vars','--tag',tag],
    deploy:['versions','deploy','--version-tag',tag+'@100%','--yes']
  };
}
function run(script,args,target,capture=false){
  const r=spawnSync(process.execPath,[resolve(root,script),...args],{
    cwd:root,encoding:'utf8',stdio:capture?['ignore','pipe','pipe']:'inherit',
    env:{...process.env,CLOUDFLARE_ACCOUNT_ID:target.account,WRANGLER_SEND_METRICS:'false',WRANGLER_HIDE_BANNER:'true',NO_COLOR:'1'}
  });
  if(r.error||r.status!==0)throw Error('Command failed: '+args.slice(0,2).join(' ')+'. Check the staging account and network before retrying.');
  return r.stdout;
}
function wrangler(args,target,capture=false,config=configPath){
  return run('node_modules/wrangler/bin/wrangler.js',[...args,'--name','payfence-staging','--config',config],target,capture);
}
function checkSecrets(target){
  const names=JSON.parse(wrangler(['secret','list','--format','json'],target,true,'wrangler.staging.jsonc'));
  return requireInstalledSecrets(names);
}
async function main(){
  const target=releaseTarget(process.argv.slice(2));
  assertPrivateConfig(JSON.parse(readFileSync(resolve(root,'wrangler.staging.jsonc'),'utf8')));
  // Validate local staging configuration but never provide these keys to Wrangler.
  selectSecrets(parseEnv(readFileSync(resolve(root,'.dev.vars'),'utf8')),target);
  await verifyAccess(target.origin);
  const before=checkSecrets(target);
  console.log('PASS Existing protected staging Worker and secret names checked');
  run('node_modules/typescript/bin/tsc',['--noEmit'],target);
  run('node_modules/vite/bin/vite.js',['build','--config','vite.staging.config.ts'],target);
  assertPrivateConfig(JSON.parse(readFileSync(resolve(root,configPath),'utf8')),true);
  for(const file of ['.dev.vars','.env'])rmSync(resolve(root,dirname(configPath),file),{force:true});
  const commands=versionCommands('pf-stage-'+Date.now()+'-'+randomBytes(4).toString('hex'));
  wrangler(commands.dry,target);
  // Recheck Access before remote writes.
  await verifyAccess(target.origin);
  wrangler(commands.upload,target);
  wrangler(commands.deploy,target);
  try{await verifyAccess(target.origin);const after=checkSecrets(target);if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Secret names changed');}
  catch{throw Error('Version deployed but Access or staging secrets could not be reverified. Check the Worker dashboard; disable its URL if Access cannot be confirmed.');}
  console.log('PASS New staging version deployed; Access and the same secret names reverified.');
  console.log('No trigger, route, queue, or secret configuration was changed by this release command. Run the hosted smoke or Turnstile test matching your staging configuration.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await main();}catch(e){console.error(e?.message||'Staging release failed.');process.exitCode=1;}
}
