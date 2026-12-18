#!/bin/bash
# Starts the local Supabase stand-in used by rpc-test.mjs and e2e.mjs (test only):
#   Postgres 16 on :54329 (data in $SCRATCH/pg/data), PostgREST on :54330, proxy.mjs on :54321 (API) and :54322 (repo).
# First time: initdb, run supabase-mirror.sql then supabase/schema.sql, put a PostgREST binary at
# $SCRATCH/dl-postgrest/postgrest and `npm i @supabase/supabase-js` in $SCRATCH (see the report / README).
SCRATCH=${SCRATCH:-/home/user/scratch-accounts}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
if ! su postgres -c "$PGBIN/pg_isready -h /tmp -p 54329" >/dev/null 2>&1; then
  su postgres -c "$PGBIN/pg_ctl -D $SCRATCH/pg/data -l $SCRATCH/pg/log.txt -o '-p 54329 -k /tmp' start" >/dev/null
fi
su postgres -c "psql -h /tmp -p 54329 -d postgres -q -v ON_ERROR_STOP=1 -f $ROOT/supabase/schema.sql" 2>&1 | grep -v NOTICE
pgrep -x postgrest >/dev/null || (cd $SCRATCH && setsid nohup ./dl-postgrest/postgrest postgrest.conf > postgrest.log 2>&1 < /dev/null &)
su postgres -c "psql -h /tmp -p 54329 -d postgres -qc \"notify pgrst, 'reload schema'\""
for p in $(pgrep -x node); do grep -q "proxy.mjs" /proc/$p/cmdline 2>/dev/null && kill $p; done; sleep 0.3
(cd "$ROOT" && SUPABASE_UMD=$SCRATCH/node_modules/@supabase/supabase-js/dist/umd/supabase.js setsid nohup node test/accounts/proxy.mjs > $SCRATCH/proxy.log 2>&1 < /dev/null &)
sleep 1.5; cat $SCRATCH/proxy.log
