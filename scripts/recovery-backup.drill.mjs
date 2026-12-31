// Optional real OpenSSL drill: ephemeral keys and fictional SQL only. Does not
// read .dev.vars, provider credentials or any database.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,copyFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {files,sealBackup,verifyBackup} from './recovery-backup.mjs';
import {fixtureRef,fixtureCommit,fixtureInventory} from './recovery-backup.fixture.mjs';

test('signed encrypted synthetic backup accepts correct keys and rejects corruption/mismatch',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'payfence-recovery-drill-'));
 const input=join(dir,'exports'),output=join(dir,'backup');
 const names=['PAYFENCE_SIGNER_KEY_PASSWORD','PAYFENCE_RECOVERY_KEY_PASSWORD'];
 const previous=Object.fromEntries(names.map(n=>[n,process.env[n]]));
 try{
  await mkdir(input,{mode:0o700});
  for(const n of names)process.env[n]=randomBytes(24).toString('hex');
  const command=(...args)=>{
   const r=spawnSync('openssl',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000,windowsHide:true});
   assert.equal(r.status,0,'Ephemeral OpenSSL operation failed.');
  };
  const makeCert=(label,env,key,cert)=>{
   command('genpkey','-algorithm','RSA','-pkeyopt','rsa_keygen_bits:3072','-aes-256-cbc','-pass','env:'+env,'-out',key);
   command('req','-new','-x509','-key',key,'-passin','env:'+env,'-sha256','-days','1','-subj','/CN=PayFence synthetic '+label,'-out',cert);
  };
  const signerCert=join(dir,'signer.pem'),signerKey=join(dir,'signer-key.pem'),recipientCert=join(dir,'recipient.pem'),recipientKey=join(dir,'recipient-key.pem');
  makeCert('signer',names[0],signerKey,signerCert);makeCert('recovery',names[1],recipientKey,recipientCert);
  const i=fixtureInventory();
  for(const file of files)await writeFile(join(input,file),file==='inventory.json'?JSON.stringify(i):'-- SYNTHETIC only '+file+'\nSELECT 1;\n',{mode:0o600});
  const seal={mode:'seal',source:fixtureRef,commit:fixtureCommit,recipientCert,signerCert,signerKey,input,output};
  const verify={mode:'verify',source:fixtureRef,signerCert,recipientCert,recipientKey,input:output};
  const r=await sealBackup(seal);assert.equal(r.files,6);
  const stored=await readdir(output);assert.deepEqual(stored.sort(),[...files.map(x=>x+'.cms'),'manifest.signed.cms'].sort());
  for(const name of stored){const cipher=await readFile(join(output,name));assert.equal(cipher.includes(Buffer.from('SYNTHETIC only')),false);}
  assert.equal((await verifyBackup(verify)).freshWithin24Hours,true);
  await assert.rejects(sealBackup(seal)); // no overwrite
  await assert.rejects(verifyBackup({...verify,source:'z'.repeat(20)}));
  await assert.rejects(verifyBackup({...verify,signerCert:recipientCert}));
  await assert.rejects(verifyBackup({...verify,recipientCert:signerCert,recipientKey:signerKey}));
  const password=process.env[names[1]];process.env[names[1]]='wrong';await assert.rejects(verifyBackup(verify));process.env[names[1]]=password;
  const restored=join(dir,'restored-inventory.json');
  await writeFile(restored,JSON.stringify(i),{mode:0o600});
  assert.equal((await verifyBackup({...verify,restored})).inventoryCompared,true);
  await writeFile(restored,JSON.stringify({...i,counts:{...i.counts,subscriptions:2}}));
  await assert.rejects(verifyBackup({...verify,restored}));
  const cipherPath=join(output,'data.sql.cms'),original=await readFile(cipherPath);
  const damaged=Buffer.from(original);damaged[damaged.length-20]^=1;
  await writeFile(cipherPath,damaged);await assert.rejects(verifyBackup(verify));
  await writeFile(cipherPath,original.subarray(0,original.length-10));await assert.rejects(verifyBackup(verify));
  await writeFile(cipherPath,original);
  // A different valid encrypted SQL file cannot be substituted for the signed hash.
  await copyFile(join(output,'schema.sql.cms'),cipherPath);await assert.rejects(verifyBackup(verify));
  await writeFile(cipherPath,original);assert.equal((await verifyBackup(verify)).files,6);
  console.log('PASS Real OpenSSL synthetic round trip, trusted signer, wrong key/source/password, mismatch, truncate, tamper, mix-and-match and overwrite guards.');
 }finally{
  for(const n of names)if(previous[n]===undefined)delete process.env[n];else process.env[n]=previous[n];
  await rm(dir,{recursive:true,force:true});
 }
});
