import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {files,backupArgs,validateInventory,compareInventory,validateManifest} from './recovery-backup.mjs';
import {fixtureRef as ref,fixtureCommit as commit,fixtureFingerprint as fingerprint,fixtureInventory} from './recovery-backup.fixture.mjs';
test('requires explicit local-only modes and a validated source/commit',()=>{
 assert.deepEqual(backupArgs(['--confirm-local-seal',ref,commit,'recipient.pem','signer.pem','signer-key.pem','source','new']),{mode:'seal',source:ref,commit,recipientCert:'recipient.pem',signerCert:'signer.pem',signerKey:'signer-key.pem',input:'source',output:'new'});
 assert.equal(backupArgs(['--confirm-local-verify',ref,'recipient.pem','recipient-key.pem','signer.pem','sealed']).mode,'verify');
 for(const args of [[],['--restore',ref],['--confirm-local-verify','prod','recipient.pem','recipient-key.pem','signer.pem','sealed'],['--confirm-local-verify',ref,'recipient.pem','sealed'],['--confirm-local-seal',ref,'HEAD','recipient.pem','signer.pem','signer-key.pem','source','new']])assert.throws(()=>backupArgs(args));
});
test('accepts complete aggregate inventory and refuses unsafe/incomplete restoration evidence',()=>{
 const i=fixtureInventory();assert.deepEqual(validateInventory(i),i);
 for(const v of [{...i,checks:{...i.checks,rls_enabled:false}},{...i,migrations:i.migrations.slice(1)},{...i,migrations:[...i.migrations,i.migrations.at(-1)]},{...i,counts:{...i.counts,pending:-1}},{...i,counts:{...i.counts,outbox:5}},{...i,counts:{...i.counts,heartbeat_rows:2}},{...i,counts:{...i.counts,email_opt_ins:3}},{...i,extra:'private'},{...i,captured_at:'invalid'}])assert.throws(()=>validateInventory(v));
});
test('inventory comparison detects both missing and extra restored records/migrations',()=>{
 const i=fixtureInventory();assert.equal(compareInventory(i,structuredClone(i)),true);
 assert.equal(compareInventory(i,{...i,counts:{...i.counts,subscriptions:2}}),false);
 assert.equal(compareInventory(i,{...i,migrations:[...i.migrations,'20270101000000']}),false);
 assert.equal(compareInventory(i,{...i,captured_at:'2026-01-01T00:00:00.000Z'}),false);
});
test('signed manifest requires exactly six files, correct source and expected signer',()=>{
 const i=fixtureInventory();
 const m={format:'payfence-backup-v1',source_ref:ref,commit,recipient:fingerprint,signer:fingerprint,captured_at:i.captured_at,sealed_at:i.captured_at,files:Object.fromEntries(files.map(k=>[k,{bytes:9,sha256:'a'.repeat(64)}]))};
 assert.deepEqual(validateManifest(m,ref,fingerprint),m);
 assert.throws(()=>validateManifest(m,'z'.repeat(20),fingerprint));
 assert.throws(()=>validateManifest(m,ref,'C'.repeat(64)));
 for(const v of [{...m,files:{...m.files,'secret.txt':m.files['data.sql']}},{...m,files:{...m.files,'data.sql':{bytes:0,sha256:'a'.repeat(64)}}},{...m,files:{...m.files,'schema.sql':{bytes:5,sha256:'bad'}}}])assert.throws(()=>validateManifest(v,ref,fingerprint));
});

test('v2 inventory preserves exact reservation count and day; old v1 cannot describe budget migration',()=>{
 const i=fixtureInventory();
 assert.equal(compareInventory(i,{...i,counts:{...i.counts,budget_reserved:0}}),false);
 assert.equal(compareInventory(i,{...i,counts:{...i.counts,budget_day_epoch:i.counts.budget_day_epoch+1}}),false);
 assert.throws(()=>validateInventory({...i,counts:{...i.counts,budget_reserved:101}}));
 assert.throws(()=>validateInventory({...i,checks:{...i.checks,budget_valid:false}}));
 const old=structuredClone(i);old.format='payfence-recovery-inventory-v1';delete old.checks.budget_valid;delete old.counts.budget_day_epoch;delete old.counts.budget_reserved;
 assert.throws(()=>validateInventory(old));old.migrations.pop();assert.deepEqual(validateInventory(old),old);assert.equal(compareInventory(old,i),false);
});

test('fresh project migration filenames match the verified recovery schema history',()=>{
 const names=readdirSync(new URL('../supabase/migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort();
 assert.ok(names.every(x=>/^\d{14}_[a-z0-9_]+\.sql$/.test(x)));
 assert.deepEqual(names.map(x=>x.split('_')[0]),fixtureInventory().migrations);
});
