#!/bin/sh
# Runs the photo control audit end to end: chains → render → retry dead ones with partners → report.
# scripts/audit.sh [out-dir] [before.json]   (ONLY=<regex> limits the gear)
set -e
cd "$(dirname "$0")/.."
OUT=${1:-target/audit/now}
mkdir -p "$OUT"
NODE="node --experimental-transform-types --no-warnings --import ./scripts/lib/ts-register.mjs"
RUSTUP_TOOLCHAIN=stable cargo build --release -q -p rig-cli
cp target/release/rig "$OUT/rig"
$NODE scripts/audit-specs.mjs target/rig-cache/library "$OUT/chains.json"
"$OUT/rig" audit --chains "$OUT/chains.json" --out "$OUT/first.json"
RETRY="$OUT/first.json" $NODE scripts/audit-specs.mjs target/rig-cache/library "$OUT/retry-chains.json"
"$OUT/rig" audit --chains "$OUT/retry-chains.json" --out "$OUT/retry.json"
node scripts/audit-merge.mjs "$OUT/first.json" "$OUT/retry.json" > "$OUT/results.json"
if [ -z "$ONLY" ]; then node scripts/audit-report.mjs "$OUT/results.json" ${2:--}; fi
