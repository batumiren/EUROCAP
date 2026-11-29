#!/usr/bin/env bash
set -euo pipefail
work="$(mktemp -d)"
pid=""
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
cat > "$work/latest.json" <<'JSON'
{"format":"EUROCAP-data-v1","tables":{"rooms":[{"id":1,"name":"CI room"}],"settings":[{"id":1,"operator_name":"CI operator","operator_email":"ci@example.test","demo_data":0}],"inventory":[{"id":1,"code":"EUR-000001","name":"CI inventory item","room_id":1,"quantity":2,"condition":"კარგი","status":"გამოყენებაში","registered_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"}]}}
JSON
export DATABASE_PATH="$work/inventory.db" EUROCAP_SNAPSHOT_PATH="$work/latest.json" AUTH_DATA_DIR="$work/auth" EUROCAP_BACKUP_DIR="$work/backups"
export NODE_ENV=production HOSTNAME=127.0.0.1 PORT=3179
unset VERCEL VERCEL_ENV BLOB_READ_WRITE_TOKEN
node .next/standalone/server.js > "$work/server.log" 2>&1 &
pid=$!
base=http://127.0.0.1:3179
for i in $(seq 1 30); do
  if curl -fsS --max-time 2 "$base/login" > /dev/null 2>&1; then break; fi
  if ! kill -0 "$pid" 2>/dev/null; then cat "$work/server.log"; exit 1; fi
  sleep 1
done
if ! curl -fsS --max-time 15 -D "$work/headers" -H "Origin: $base" -H 'Content-Type: application/json' --data '{"username":"admin","password":"admin"}' "$base/api/auth/login" > "$work/login.json"; then cat "$work/server.log"; exit 1; fi
cookie="$(sed -n 's/^[Ss]et-[Cc]ookie: \(euro_session=[^;]*\).*/\1/p' "$work/headers" | head -1)"
test -n "$cookie"
for endpoint in inventory rooms; do
  if ! curl -fsS --max-time 20 -H "Cookie: $cookie" "$base/api/$endpoint" > "$work/$endpoint.json"; then cat "$work/server.log"; exit 1; fi
done
node -e 'const fs=require("fs"); const a=JSON.parse(fs.readFileSync(process.argv[1])); const b=JSON.parse(fs.readFileSync(process.argv[2])); if(a.summary.records!==1 || a.summary.units!==2 || a.items[0].name!=="CI inventory item" || b.rooms.length!==1) throw Error("Unexpected restored inventory"); console.log("Standalone login, snapshot recovery, inventory and rooms API passed on "+process.version)' "$work/inventory.json" "$work/rooms.json"
