#!/bin/bash
# Pre-demo check: tests, evals, clean restart (fresh seeded queue), live model smoke. Usage: bash scripts/precheck.sh [--live]
set -u
cd "$(dirname "$0")/.." || exit 1
ok() { printf '  \033[32mOK\033[0m  %s\n' "$1"; }
bad() { printf '  \033[31mFAIL\033[0m %s\n' "$1"; FAILED=1; }
FAILED=0
echo "1/4 tests";  T=$(AUDIT_FILE=$(mktemp) npm test 2>&1 | grep -E '^# (pass|fail)' | tr '\n' ' '); case "$T" in *"fail 0"*) ok "$T";; *) bad "$T";; esac
echo "2/4 evals";  E=$(AUDIT_FILE=$(mktemp) node evals/run.js 2>&1 | grep -E 'passed' | tr '\n' ' ')
ALLPASS=$(printf '%s' "$E" | grep -oE '[0-9]+/[0-9]+' | awk -F/ '$1!=$2{bad=1} END{print (NR>0 && !bad)?"yes":"no"}')
[ "$ALLPASS" = yes ] && ok "$E" || bad "$E"
echo "3/4 restart (fresh queue, empty audit log)"
PID=$(lsof -ti tcp:4317 -sTCP:LISTEN); [ -n "$PID" ] && kill $PID && sleep 1
rm -f data/audit.log.jsonl
EXTRACTOR=mock nohup node server.js > /tmp/eeo-server.log 2>&1 &
sleep 2
N=$(curl -s localhost:4317/api/proposals | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).length)}catch{console.log(0)}})')
[ "$N" = "5" ] && ok "server up on http://localhost:4317 with 5 sample requests" || bad "server not ready (queue=$N), see /tmp/eeo-server.log"
echo "4/4 live model"
if [ "${1:-}" = "--live" ]; then
  post() { curl -s -m 40 -H 'Content-Type: application/json' -X POST "localhost:4317$1" -d "$2"; }
  post /api/mode '{"mode":"real"}' >/dev/null
  A=$(post /api/ask '{"question":"What happens when my prototype expires?","asker":"precheck@example.com"}')
  post /api/mode '{"mode":"mock"}' >/dev/null
  case "$A" in *'"answered_by":"model"'*) ok "Claude answered from the handbook; toggle is back on Offline demo";; *) bad "live model did not answer: ${A:0:160}";; esac
  rm -f data/audit.log.jsonl
else echo "  skipped (run with --live to test Claude)"; fi
[ $FAILED = 0 ] && echo "READY. Chrome window ~1280px wide, zoom 125%, share only that window." || echo "NOT READY: fix the FAIL lines above."
