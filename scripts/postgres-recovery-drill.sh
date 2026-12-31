#!/usr/bin/env bash
# Local synthetic PostgreSQL only. No connection strings, cloud credentials,
# external addresses, existing clusters, live data, or uploaded backup artifacts.
set -euo pipefail
umask 077
[[ $# == 1 && "$1" = /* ]] || { echo 'Usage: bash scripts/postgres-recovery-drill.sh /absolute/postgresql/bin'; exit 2; }
bindir=$1
for x in initdb pg_ctl psql createdb pg_dump pg_restore; do
  [[ -x "$bindir/$x" ]] || { echo "Missing local PostgreSQL binary: $x"; exit 2; }
done
[[ $(id -u) != 0 ]] || { echo 'Refusing to run PostgreSQL as root.'; exit 2; }
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
tmp=$(mktemp -d /tmp/pf-pg-drill.XXXXXXXX)
# Ignore all inherited libpq parameters and credential files; use private sockets
# and two brand-new clusters with TCP disabled. Neither can reach a hosted DB.
pg() { env -i PATH=/usr/bin:/bin HOME="$tmp" LC_ALL=C "$bindir/$1" "${@:2}"; }
cleanup() {
  for id in source restored; do
    if [[ -f "$tmp/$id/data/postmaster.pid" ]]; then
      pg pg_ctl -D "$tmp/$id/data" -m immediate -w stop >/dev/null 2>&1 || { echo 'Temporary cluster cleanup needs attention.' >&2; return 1; }
    fi
  done
  rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
for id in source restored; do
  mkdir -m 700 "$tmp/$id" "$tmp/$id/socket"
  pg initdb -D "$tmp/$id/data" -U pf_drill --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8 >/dev/null
  pg pg_ctl -D "$tmp/$id/data" -l "$tmp/$id/server.log" -o "-c listen_addresses='' -k $tmp/$id/socket -c unix_socket_permissions=0700" -w start >/dev/null
  pg createdb -h "$tmp/$id/socket" -U pf_drill fixture
  pg psql -X -v ON_ERROR_STOP=1 -h "$tmp/$id/socket" -U pf_drill -d fixture -q -c 'create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;'
done
sql() { local target=$1; shift; pg psql -X -v ON_ERROR_STOP=1 -h "$tmp/$target/socket" -U pf_drill -d fixture "$@"; }
sql source -q -f "$root/tests/sql/recovery-drill-bootstrap.sql"
shopt -s nullglob
migrations=("$root"/supabase/migrations/*.sql)
(( ${#migrations[@]} >= 5 )) || { echo 'Missing app migrations'; exit 1; }
for migration in "${migrations[@]}"; do
  version=${migration##*/}; version=${version%%_*}; [[ $version =~ ^[0-9]+$ ]] || exit 2
  sql source -q --single-transaction -f "$migration" -c "insert into supabase_migrations.schema_migrations values ('$version');"
done
sql source -q -f "$root/tests/sql/staging_quota.sql" -f "$root/tests/sql/staging_operations.sql" -f "$root/tests/sql/staging_budget.sql"
# Two independent sessions contend for the final available reservation.
sql source -q -f "$root/tests/sql/recovery-budget-race-setup.sql"
sql source -qAt -c "begin; set local role service_role; select count(*) from public.claim_renewal('00000000-0000-4000-8000-000000000093'); select pg_sleep(0.2); commit;" > "$tmp/race-a" &
first=$!
sql source -qAt -c "begin; set local role service_role; select count(*) from public.claim_renewal('00000000-0000-4000-8000-000000000094'); select pg_sleep(0.2); commit;" > "$tmp/race-b" &
second=$!
wait "$first"; wait "$second"
[[ $(cat "$tmp/race-a" "$tmp/race-b" | grep -E '^[01]$' | sort | tr -d '\n') == 01 ]]
sql source -q -f "$root/tests/sql/recovery-budget-race-verify.sql"
echo 'PASS Two concurrent PostgreSQL claims competed for the last daily reservation; exactly one succeeded.'
sql source -q -f "$root/tests/sql/recovery-drill-fixtures.sql"
sql source -At -f "$root/docs/recovery-inventory.sql" > "$tmp/source-inventory.json"
sql source -At -f "$root/tests/sql/recovery-drill-content.sql" > "$tmp/source-content.json"
start=$(date +%s)
pg pg_dump -h "$tmp/source/socket" -U pf_drill -d fixture --format=custom -f "$tmp/fixture.dump"
pg pg_restore -h "$tmp/restored/socket" -U pf_drill -d fixture --single-transaction --exit-on-error "$tmp/fixture.dump"
sql restored -At -f "$root/docs/recovery-inventory.sql" > "$tmp/restored-inventory.json"
sql restored -At -f "$root/tests/sql/recovery-drill-content.sql" > "$tmp/restored-content.json"
# Exercise the same production backup validator on the actual SQL output,
# not only on the hand-authored fixture metadata.
(cd "$root" && node --input-type=module - "$tmp" <<'JS'
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compareInventory} from './scripts/recovery-backup.mjs';
const dir=process.argv[2];
const read=name=>JSON.parse(readFileSync(join(dir,name),'utf8'));
if(!compareInventory(read('source-inventory.json'),read('restored-inventory.json')))throw Error('Backup validator rejected actual PostgreSQL inventory.');
console.log('PASS Real SQL recovery inventories accepted by the production backup validator.');
JS
)

python3 - "$tmp" <<'PY'
import json, pathlib, sys
p = pathlib.Path(sys.argv[1])
a=json.loads((p/'source-inventory.json').read_text()); b=json.loads((p/'restored-inventory.json').read_text())
for d in (a,b):
    assert d.pop('captured_at'), 'No capture timestamp'
    assert len(d['checks']) == 14 and all(v is True for v in d['checks'].values()), 'Recovery invariants failed'
    assert d['counts']['budget_day_epoch'] > 0 and d['counts']['budget_reserved']==1, 'Budget not captured'
    assert {k:v for k,v in d['counts'].items() if not k.startswith('budget_')}==dict(auth_users=2,auth_identities=2,subscriptions=2,preferences=2,outbox=3,heartbeat_rows=1,pending=1,sending=0,sent=1,failed=0,uncertain=1,cancelled=0,email_opt_ins=1), 'Unexpected fixture counts'
assert a==b, 'Restored inventory differs'
assert json.loads((p/'source-content.json').read_text()) == json.loads((p/'restored-content.json').read_text()), 'Restored fixture rows differ'
print('PASS All 14 inventory checks, migration history and exact synthetic rows restored')
PY
sql restored -q -f "$root/tests/sql/recovery-drill-behavior.sql"
sql restored -At -f "$root/tests/sql/recovery-drill-content.sql" > "$tmp/after-content.json"
cmp "$tmp/restored-content.json" "$tmp/after-content.json"
echo "PASS Restored database enforces account isolation, quota, deduplication, claim-time consent, terminal delivery protection and cascade deletion; transactions rolled back."
echo "PASS Isolated PostgreSQL synthetic dump/restore and validation ($(( $(date +%s) - start ))s); no hosted database, Auth server or delivery used."
