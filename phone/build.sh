#!/bin/bash
# Builds the phone version into dist/phone/, ready to be put on any web server with https.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
. ./env.sh
rm -rf dist/phone
mkdir -p dist/phone
cp phone/site/* dist/phone/
# Where the relay for stock prices is. Without it, everything but stocks works.
relay=${CHARTS_RELAY:-$(cat phone/worker/address 2>/dev/null || true)}
if [ -n "$relay" ]; then sed -i "s#https://relay\.invalid#$relay#g" dist/phone/index.html dist/phone/page.js; else echo "No phone/worker/address, so this build has no stocks" >&2; fi
blood build charts.phone --target wasm32-unknown-unknown --emit cdylib --opt s -o dist/phone/chart.wasm
# Phones keep the files until this changes.
version=$(cat dist/phone/* | sha256sum | cut -c1-12)
sed -i "s/charts-dev/charts-$version/" dist/phone/sw.js
grep -q "charts-$version" dist/phone/sw.js
# The chart contains parts of Blood, so its license notices go with it.
(cd "$BLOOD_DIR" && cat LICENSE THIRD-PARTY-NOTICES.md UNICODE-LICENSE.txt) > dist/phone/THIRD-PARTY-LICENSES.txt
cp LICENSE dist/phone/LICENSE.txt
ls -l dist/phone
