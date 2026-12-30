// Offline protection for Supabase's official logical exports. Never connects
// to a DB, executes SQL, uploads data, signs in or restores a project.
import {spawn} from 'node:child_process';
import {createHash,X509Certificate} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {lstat,mkdir,realpath,readdir,readFile,rm} from 'node:fs/promises';
import {basename,dirname,resolve,relative,isAbsolute,sep,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable,Writable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const files=['roles.sql','schema.sql','data.sql','history_schema.sql','history_data.sql','inventory.json'];
const CHECKS=['rls_enabled','owner_policies_present','private_tables_restricted','anonymous_owner_tables_restricted','private_rpcs_restricted','quota_constraints_present','quota_trigger_enabled','protected_columns','cascade_constraints_present','quota_data_valid','subscription_owners_valid','preference_owners_valid','outbox_owners_valid'];
const COUNTS=['auth_users','auth_identities','subscriptions','preferences','outbox','heartbeat_rows','pending','sending','sent','failed','uncertain','cancelled','email_opt_ins'];
const baseMigrations=['20261229074034','20261229074316','20261230024836','20261230030025'];
const budgetMigration='20261230174742';
const checksV2=[...CHECKS,'budget_valid'],countsV2=[...COUNTS,'budget_day_epoch','budget_reserved'];
const MAX_JSON=64*1024;
const refOK=v=>typeof v==='string'&&/^[a-z0-9]{20}$/.test(v);
const shaOK=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const fingerprintOK=v=>typeof v==='string'&&/^[a-fA-F0-9]{64}$/.test(v);
const nat=v=>Number.isSafeInteger(v)&&v>=0;
const hashOK=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const utc=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const exactKeys=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const fail=()=>{throw Error('Backup verification failed. No plaintext or credentials printed.');};
export function validateInventory(v){
 const v2=v?.format==='payfence-recovery-inventory-v2';
 const checks=v2?checksV2:CHECKS,counts=v2?countsV2:COUNTS;
 if(!exactKeys(v,['format','captured_at','checks','migrations','counts'])||(!v2&&v.format!=='payfence-recovery-inventory-v1')||!utc(v.captured_at)||
    !exactKeys(v.checks,checks)||!checks.every(k=>v.checks[k]===true)||
    !Array.isArray(v.migrations)||v.migrations.length>1000||v.migrations.some(x=>typeof x!=='string'||!/^\d{14}$/.test(x))||
    v.migrations.some((x,i)=>i>0&&x<=v.migrations[i-1])||!baseMigrations.every(x=>v.migrations.includes(x))||
    v.migrations.includes(budgetMigration)!==v2||!exactKeys(v.counts,counts)||!counts.every(k=>nat(v.counts[k])))fail();
 const c=v.counts;
 if(c.preferences>c.auth_users||c.subscriptions/1000>c.auth_users||c.email_opt_ins>c.preferences||c.heartbeat_rows>1||
   c.pending+c.sending+c.sent+c.failed+c.uncertain+c.cancelled!==c.outbox||v2&&c.budget_reserved>100)fail();
 return v;
}
export function compareInventory(source,restored){
 validateInventory(source);validateInventory(restored);
 return source.format===restored.format&&Date.parse(restored.captured_at)>=Date.parse(source.captured_at)&&
   source.migrations.length===restored.migrations.length&&source.migrations.every((v,i)=>v===restored.migrations[i])&&
   Object.keys(source.counts).every(k=>source.counts[k]===restored.counts[k]);
}
export function validateManifest(m,expectedRef,expectedSigner){
 if(!exactKeys(m,['format','source_ref','commit','recipient','signer','captured_at','sealed_at','files'])||
   m.format!=='payfence-backup-v1'||!refOK(m.source_ref)||m.source_ref!==expectedRef||!shaOK(m.commit)||
   !fingerprintOK(m.recipient)||!fingerprintOK(m.signer)||m.signer.toUpperCase()!==expectedSigner.toUpperCase()||
   !utc(m.captured_at)||!utc(m.sealed_at)||Date.parse(m.captured_at)>Date.parse(m.sealed_at)+300000||
   !exactKeys(m.files,files)||!files.every(k=>exactKeys(m.files[k],['bytes','sha256'])&&nat(m.files[k].bytes)&&m.files[k].bytes>0&&hashOK(m.files[k].sha256)))fail();
 return m;
}
export function backupArgs(args){
 const [mode,source,...rest]=args;
 if(!refOK(source))fail();
 if(mode==='--confirm-local-seal'&&rest.length===6&&shaOK(rest[0])&&rest.slice(1).every(Boolean)){
  return {mode:'seal',source,commit:rest[0],recipientCert:rest[1],signerCert:rest[2],signerKey:rest[3],input:rest[4],output:rest[5]};
 }
 if(mode==='--confirm-local-verify'&&(rest.length===4||rest.length===5)&&rest.every(Boolean)){
  return {mode:'verify',source,recipientCert:rest[0],recipientKey:rest[1],signerCert:rest[2],input:rest[3],restored:rest[4]};
 }
 fail();
}
const inside=(parent,path)=>{const r=relative(parent,path);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));};
async function outsideRepo(path){
 const p=await realpath(path);
 if(inside(await realpath(root),p))fail();
 return p;
}
async function regularFile(path){
 const s=await lstat(path);
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size<=0)fail();
 return s;
}
async function exactDirectory(dir,names){
 const p=await outsideRepo(dir);
 const s=await lstat(p);if(!s.isDirectory())fail();
 const namesOnDisk=await readdir(p);
 if(namesOnDisk.length!==names.length||names.some(n=>!namesOnDisk.includes(n)))fail();
 for(const n of names)await regularFile(join(p,n));
 return p;
}
async function readInventory(path){
 const s=await regularFile(path);if(s.size>MAX_JSON)fail();
 const bytes=await readFile(path);if(bytes.length>MAX_JSON)fail();
 return {inventory:validateInventory(JSON.parse(bytes.toString('utf8'))),bytes};
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function tally(limit=Infinity){
 let bytes=0;const h=createHash('sha256');
 return {update(chunk){bytes+=chunk.length;if(bytes>limit)fail();h.update(chunk);},
   result:()=>({bytes,sha256:h.digest('hex')})};
}
function boundedBuffer(limit=MAX_JSON){
 let size=0;const chunks=[];
 const sink=new Writable({write(chunk,_encoding,cb){
  size+=chunk.length;if(size>limit){cb(Error('Backup metadata too large.'));return;}chunks.push(chunk);cb();
 }});
 return {sink,value:()=>Buffer.concat(chunks)};
}
// Standard CMS via OpenSSL 3: AES-256-GCM AuthEnvelopedData, RSA-OAEP
// SHA-256 key wrapping and a detached trust decision (pinned operator cert).
// No key password on command line. Supply it in the local process environment.
async function openssl(args,input,output){
 const child=spawn('openssl',['cms','-binary',...args],{
  shell:false,windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:15*60*1000
 });
 child.stderr.resume(); // never print certificate, provider or file details
 const exit=new Promise(resolve=>{child.on('error',()=>resolve(-1));child.on('close',code=>resolve(code));});
 const results=await Promise.allSettled([pipeline(input,child.stdin),pipeline(child.stdout,output),exit]);
 if(results.some(r=>r.status==='rejected')||results[2].value!==0)fail();
}
async function certInfo(path,forSeal=false){
 const real=await outsideRepo(path);const s=await regularFile(real);if(s.size>MAX_JSON)fail();
 const pem=(await readFile(real,'utf8')).trim();
 if(!/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+\r?\n-----END CERTIFICATE-----$/.test(pem))fail();
 const cert=new X509Certificate(pem);
 if(cert.publicKey.asymmetricKeyType!=='rsa'||cert.publicKey.asymmetricKeyDetails.modulusLength<3072)fail();
 if(forSeal&&(Date.parse(cert.validFrom)>Date.now()||Date.parse(cert.validTo)<Date.now()))fail();
 return {path:real,fingerprint:digest(cert.raw).toUpperCase()};
}
async function keyPath(path,passwordEnv){
 if(!process.env[passwordEnv])fail();
 const real=await outsideRepo(path);const s=await regularFile(real);if(s.size>MAX_JSON)fail();
 // A genuine encrypted PKCS#8 key; refuse an unencrypted private-key file.
 const key=await readFile(real,'utf8');if(!key.startsWith('-----BEGIN ENCRYPTED PRIVATE KEY-----'))fail();
 return real;
}
async function encrypt(input,path,recipient){
 const stats=tally();
 const hashed=Readable.from((async function*(){for await(const chunk of input){stats.update(chunk);yield chunk;}})());
 await openssl(['-encrypt','-aes-256-gcm','-recip',recipient.path,'-keyopt','rsa_padding_mode:oaep',
  '-keyopt','rsa_oaep_md:sha256','-outform','DER','-stream'],hashed,createWriteStream(path,{flags:'wx',mode:0o600}));
 return stats.result();
}
async function decrypt(path,sink,recipient,key){
 await regularFile(path);
 await openssl(['-decrypt','-inform','DER','-recip',recipient.path,'-inkey',key,
  '-passin','env:PAYFENCE_RECOVERY_KEY_PASSWORD'],createReadStream(path),sink);
}
async function signManifest(manifest,signer,key){
 const b=boundedBuffer(MAX_JSON);
 await openssl(['-sign','-signer',signer.path,'-inkey',key,'-passin','env:PAYFENCE_SIGNER_KEY_PASSWORD',
  '-md','sha256','-nodetach','-outform','DER'],Readable.from([Buffer.from(JSON.stringify(manifest))]),b.sink);
 return b.value();
}
async function verifyManifest(signed,signer){
 const b=boundedBuffer(MAX_JSON);
 // -noverify skips CA-chain validation only. -nointern forces use of the
 // independently pinned signer certificate, and -verify verifies signature.
 await openssl(['-verify','-verify_retcode','-inform','DER','-nointern','-certfile',signer.path,'-noverify'],
  Readable.from([signed]),b.sink);
 return JSON.parse(b.value().toString('utf8'));
}
export async function sealBackup(options){
 if(options.mode!=='seal'||!refOK(options.source)||!shaOK(options.commit))fail();
 const recipient=await certInfo(options.recipientCert,true),signer=await certInfo(options.signerCert,true);
 if(recipient.fingerprint===signer.fingerprint)fail();
 const signingKey=await keyPath(options.signerKey,'PAYFENCE_SIGNER_KEY_PASSWORD');
 const input=await exactDirectory(options.input,files);
 const requested=resolve(options.output);
 const parent=await outsideRepo(dirname(requested));const output=join(parent,basename(requested));
 if(inside(input,output)||inside(output,input)||inside(await realpath(root),output))fail();
 const {inventory,bytes}=await readInventory(join(input,'inventory.json'));
 const now=new Date().toISOString();
 if(Date.parse(inventory.captured_at)>Date.parse(now)+300000)fail();
 // Never overwrite an existing backup or put plaintext into the output set.
 await mkdir(output,{mode:0o700});
 try{
  const manifest={format:'payfence-backup-v1',source_ref:options.source,commit:options.commit,recipient:recipient.fingerprint,
   signer:signer.fingerprint,captured_at:inventory.captured_at,sealed_at:now,files:{}};
  for(const name of files){
   const stats=await encrypt(createReadStream(join(input,name)),join(output,name+'.cms'),recipient);
   if(stats.bytes<=0||(name==='inventory.json'&&(stats.bytes!==bytes.length||stats.sha256!==digest(bytes))))fail();
   manifest.files[name]=stats;
  }
  validateManifest(manifest,options.source,signer.fingerprint);
  const signed=await signManifest(manifest,signer,signingKey);
  await encrypt(Readable.from([signed]),join(output,'manifest.signed.cms'),recipient);
  return {files:files.length,sourceCapturedAt:manifest.captured_at};
 }catch(error){
  // Only this newly created ciphertext directory, never source exports.
  await rm(output,{recursive:true,force:true}).catch(()=>{});
  throw error;
 }
}
export async function verifyBackup(options){
 if(options.mode!=='verify'||!refOK(options.source))fail();
 const recipient=await certInfo(options.recipientCert),signer=await certInfo(options.signerCert);
 if(recipient.fingerprint===signer.fingerprint)fail();
 const recoveryKey=await keyPath(options.recipientKey,'PAYFENCE_RECOVERY_KEY_PASSWORD');
 const input=await exactDirectory(options.input,[...files.map(x=>x+'.cms'),'manifest.signed.cms']);
 const manifestBuf=boundedBuffer();
 await decrypt(join(input,'manifest.signed.cms'),manifestBuf.sink,recipient,recoveryKey);
 const m=validateManifest(await verifyManifest(manifestBuf.value(),signer),options.source,signer.fingerprint);
 if(m.recipient!==recipient.fingerprint)fail();
 let inventory;
 for(const name of files){
  const expected=m.files[name];
  if(name==='inventory.json'){
   if(expected.bytes>MAX_JSON)fail();
   const buf=boundedBuffer(expected.bytes);await decrypt(join(input,name+'.cms'),buf.sink,recipient,recoveryKey);
   const bytes=buf.value();if(bytes.length!==expected.bytes||digest(bytes)!==expected.sha256)fail();
   inventory=validateInventory(JSON.parse(bytes.toString('utf8')));continue;
  }
  const stats=tally(expected.bytes);
  // Hash plaintext in memory, then discard it. No extraction or SQL execution.
  const sink=new Writable({write(chunk,_,cb){try{stats.update(chunk);cb();}catch(error){cb(error);}}});
  await decrypt(join(input,name+'.cms'),sink,recipient,recoveryKey);
  const actual=stats.result();
  if(actual.bytes!==expected.bytes||actual.sha256!==expected.sha256)fail();
 }
 if(!inventory||inventory.captured_at!==m.captured_at)fail();
 const age=Date.now()-Date.parse(m.captured_at);
 if(age < -300000||Date.parse(m.sealed_at)>Date.now()+300000)fail();
 if(options.restored){
  const restoredPath=await outsideRepo(options.restored);
  if(!compareInventory(inventory,(await readInventory(restoredPath)).inventory))fail();
 }
 return {files:files.length,sourceCapturedAt:m.captured_at,freshWithin24Hours:age<=86400000,inventoryCompared:Boolean(options.restored)};
}
async function main(){
 const options=backupArgs(process.argv.slice(2));
 if(options.mode==='seal'){
  const r=await sealBackup(options);
  console.log('PASS Signed and encrypted '+r.files+' backup files. Verification with the recovery private key is still required.');
 }else{
  const r=await verifyBackup(options);
  console.log('PASS Expected signer, ciphertext integrity and SHA-256 matched for '+r.files+' backup files. No plaintext written.');
  if(r.inventoryCompared)console.log('PASS Isolated restored inventory matches the signed source inventory. This is not a behavioral restore test.');
  if(!r.freshWithin24Hours){console.error('CHECK: Verified backup is older than proposed 24-hour recovery point target.');process.exitCode=1;}
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch{console.error('Backup command refused or incomplete. Check explicit opt-in, paths, inventory, OpenSSL certificates/keys/version and backup runbook. No provider data, key material or plaintext printed.');process.exitCode=2;}
}
