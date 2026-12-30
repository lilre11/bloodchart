#!/bin/bash
# Builds the phone version into dist/phone/, ready to be put on any web server with https.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
. ./env.sh
rm -rf dist/phone
mkdir -p dist/phone
cp phone/site/* dist/phone/
blood build charts.phone --target wasm32-unknown-unknown --emit cdylib --opt s -o dist/phone/chart.wasm
# Phones keep the files until this changes.
version=$(cat dist/phone/* | sha256sum | cut -c1-12)
sed -i "s/charts-dev/charts-$version/" dist/phone/sw.js
grep -q "charts-$version" dist/phone/sw.js
# The chart contains parts of Blood, so its license notices go with it.
(cd "$BLOOD_DIR" && cat LICENSE THIRD-PARTY-NOTICES.md UNICODE-LICENSE.txt) > dist/phone/THIRD-PARTY-LICENSES.txt
ls -l dist/phone
