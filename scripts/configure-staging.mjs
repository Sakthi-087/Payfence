// Configure only the existing, Access-protected staging Worker.
// Application keys are read from the local ignored .dev.vars and piped directly
// to Wrangler. No dotenv file or secret values are uploaded to GitHub.
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import {assertPrivateConfig} from './deploy-staging.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const worker='payfence-staging';
const keys=['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SERVICE_ROLE_KEY','APP_ORIGIN'];

export function parseTarget(args){
  const [optIn,origin,ref,account,...rest]=args;
  if(optIn!=='--confirm-staging'||rest.length||!origin||!ref||!account)throw Error('Usage: npm run configure:staging -- --confirm-staging https://payfence-staging.YOUR-SUBDOMAIN.workers.dev STAGING_PROJECT_REF CLOUDFLARE_ACCOUNT_ID');
  if(!/^https:\/\/payfence-staging\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(origin))throw Error('Expected the exact HTTPS payfence-staging workers.dev origin, no trailing slash.');
  if(!/^[a-z0-9]{20}$/.test(ref))throw Error('Expected a dedicated 20-character Supabase staging project reference.');
  if(!/^[a-f0-9]{32}$/.test(account))throw Error('Expected a 32-character Cloudflare account ID.');
  return {origin,ref,account};
}

function matchesKey(key,ref,role){
  if(typeof key!=='string'||key.length<24||/\s/.test(key))return false;
  if(role==='anon'&&key.startsWith('sb_publishable_'))return true;
  if(role==='service_role'&&key.startsWith('sb_secret_'))return true;
  // Legacy keys carry the project reference and role in their JWT payload.
  // This is a format/target check, not cryptographic token verification.
  try{
    const pieces=key.split('.');
    if(pieces.length!==3)return false;
    const claim=JSON.parse(Buffer.from(pieces[1],'base64url').toString('utf8'));
    return claim.ref===ref&&claim.role===role;
  }catch{return false;}
}
export function selectSecrets(local,target){
  if(local.SUPABASE_URL!==`https://${target.ref}.supabase.co`)throw Error('Local SUPABASE_URL does not match the confirmed staging project.');
  if(!matchesKey(local.SUPABASE_PUBLISHABLE_KEY,target.ref,'anon')||
     !matchesKey(local.SUPABASE_SERVICE_ROLE_KEY,target.ref,'service_role')||
     local.SUPABASE_PUBLISHABLE_KEY===local.SUPABASE_SERVICE_ROLE_KEY)throw Error('Valid separate staging publishable and server-only keys are required.');
  return {SUPABASE_URL:local.SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY:local.SUPABASE_PUBLISHABLE_KEY,SUPABASE_SERVICE_ROLE_KEY:local.SUPABASE_SERVICE_ROLE_KEY,APP_ORIGIN:target.origin};
}
export function isAccessChallenge(response){
  if(![302,303,307,308].includes(response.status))return false;
  try{
    const u=new URL(response.headers.get('location'));
    return u.protocol==='https:'&&u.hostname.endsWith('.cloudflareaccess.com')&&u.pathname.startsWith('/cdn-cgi/access/login/')&&!u.username&&!u.password;
  }catch{return false;}
}
export async function verifyAccess(origin,fetcher=fetch){
  for(const path of ['/','/api/config']){
    let r;
    try{r=await fetcher(origin+path,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});}catch{throw Error('Could not verify staging Access; no credentials uploaded. Check the network and the Worker URL.');}
    if(!isAccessChallenge(r))throw Error('Access challenge not verified for '+path+' (HTTP '+r.status+'). Enable Access for ALL traffic, then enable the production workers.dev URL. Keep previews disabled.');
  }
}
function runWrangler(args,target,input){
  const r=spawnSync(process.execPath,[resolve(root,'node_modules/wrangler/bin/wrangler.js'),...args,'--name',worker,'--config','wrangler.staging.jsonc'],{
    cwd:root,encoding:'utf8',input,stdio:['pipe','pipe','pipe'],
    env:{...process.env,CLOUDFLARE_ACCOUNT_ID:target.account,WRANGLER_SEND_METRICS:'false',WRANGLER_HIDE_BANNER:'true',NO_COLOR:'1'},
    timeout:180000
  });
  // Do not print CLI output after providing stdin secrets, even on failure.
  if(r.error||r.status!==0)throw Error('Wrangler '+args.slice(0,2).join(' ')+' failed. Verify your login/account and network; no secret values have been printed. If an upload was attempted, retry this command to verify.');
  return r.stdout;
}
export function permittedExistingSecrets(names){
  if(!Array.isArray(names)||names.some(x=>typeof x?.name!=='string'||!keys.includes(x.name)))throw Error('Unexpected existing secret configuration; stopping. This command is only for the isolated staging Worker without email or Turnstile.');
}
function listSecrets(target){
  let names;
  try{names=JSON.parse(runWrangler(['secret','list','--format','json'],target));}
  catch{throw Error('Could not verify existing staging Worker and secret names. No upload attempted by this check. Confirm Wrangler login and account.');}
  permittedExistingSecrets(names);
  return names.map(x=>x.name);
}
async function main(){
  const target=parseTarget(process.argv.slice(2));
  assertPrivateConfig(JSON.parse(readFileSync(resolve(root,'wrangler.staging.jsonc'),'utf8')));
  const secret=selectSecrets(parseEnv(readFileSync(resolve(root,'.dev.vars'),'utf8')),target);
  await verifyAccess(target.origin);
  console.log('PASS Cloudflare Access challenges anonymous page and API requests');
  listSecrets(target); // confirms existing isolated Worker in the selected account
  console.log('PASS Existing staging Worker checked');
  runWrangler(['secret','bulk'],target,JSON.stringify(secret));
  const installed=listSecrets(target);
  if(!keys.every(k=>installed.includes(k)))throw Error('Secret names are incomplete after upload. Retry or inspect staging Worker settings.');
  console.log('PASS Four staging application secrets installed and verified by name');
  try{await verifyAccess(target.origin);}
  catch{throw Error('Secrets were uploaded but Access could not be reverified. Disable the staging URL until its Access policy is confirmed.');}
  console.log('PASS Cloudflare Access remains enabled');
  console.log('Open the protected staging URL, sign in to Access, and visit /api/config to confirm configured:true. Brevo and Turnstile were not configured.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await main();}catch(e){console.error(e?.message||'Configuration failed.');process.exitCode=1;}
}
