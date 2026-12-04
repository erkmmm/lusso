#!/bin/bash
set -euo pipefail
# No linked project, API credentials, socket mount or network inside the DB.
readonly image="${1:?pass the pinned official Supabase Postgres image}"
[[ "$image" =~ ^supabase/postgres:[a-zA-Z0-9.-]+@sha256:[a-f0-9]{64}$ ]]
container="$(docker run --detach --network none --env POSTGRES_PASSWORD=verification-fixture "$image")"
trap 'docker rm -f "$container" >/dev/null' EXIT
for _ in {1..40}; do
  if docker exec --user postgres "$container" pg_isready -U postgres -h /var/run/postgresql -q &&
     docker exec --user postgres "$container" psql -U postgres -Atqc 'select 1' | grep -qx 1; then
    break
  fi
  sleep 2
done
for file in verification/supabase/quote-prerequisites.sql supabase/migrations/20261105023755_quote_line_gst_rounding.sql verification/supabase/quote-assertions.sql; do
  docker exec -i --user postgres "$container" psql -X -v ON_ERROR_STOP=1 -U postgres < "$file"
done
printf '%s\n' "Supabase Postgres quote migration rehearsal passed for $(git rev-parse HEAD)."
