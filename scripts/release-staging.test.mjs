import {test} from 'node:test';
import assert from 'node:assert/strict';
import {releaseTarget,requireInstalledSecrets,versionCommands} from './release-staging.mjs';

const origin='https://payfence-staging.example.workers.dev';
const ref='abcdefghijklmnopqrst';
const account='0123456789abcdef0123456789abcdef';
const args=['--confirm-staging-release',origin,ref,account];
test('release requires explicit opt-in and an isolated staging target',()=>{
  assert.deepEqual(releaseTarget(args),{origin,ref,account});
  assert.throws(()=>releaseTarget(args.slice(1)));
  assert.throws(()=>releaseTarget([args[0],'https://payfence.example.workers.dev',ref,account]));
  assert.throws(()=>releaseTarget([args[0],origin,'production',account]));
  assert.throws(()=>releaseTarget([...args,'extra']));
});
test('release requires the four staging secrets and permits only the optional Turnstile and pause bindings',()=>{
  const names=['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SERVICE_ROLE_KEY','APP_ORIGIN'].map(name=>({name}));
  assert.doesNotThrow(()=>requireInstalledSecrets(names));
  assert.doesNotThrow(()=>requireInstalledSecrets([...names,{name:'TURNSTILE_SITE_KEY'},{name:'RENEWAL_DELIVERY_PAUSED'}]));
  assert.throws(()=>requireInstalledSecrets([...names,{name:'TURNSTILE_SECRET_KEY'}]));
  assert.throws(()=>requireInstalledSecrets(names.slice(1)));
  assert.throws(()=>requireInstalledSecrets([...names,{name:'BREVO_API_KEY'}]));
  assert.throws(()=>requireInstalledSecrets([...names.slice(1),names[1]]));
});
test('release uploads a unique version then deploys only that version, not triggers or secrets',()=>{
  const tag='pf-stage-123456789-0123abcd';
  assert.deepEqual(versionCommands(tag),{
    dry:['versions','upload','--dry-run','--outdir','dist/staging/dry-run'],
    upload:['versions','upload','--keep-vars','--tag',tag],
    deploy:['versions','deploy','--version-tag',tag+'@100%','--yes']
  });
  assert.throws(()=>versionCommands('latest'));
});
