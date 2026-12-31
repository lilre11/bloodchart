#!/bin/bash
# Builds the phone version and puts it online at https://bloodcharts.github.io/. That repository holds only
# the built files. Leaves your files, your index and the branch you are on alone.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
site=https://github.com/bloodcharts/bloodcharts.github.io.git
bash phone/build.sh
# Tells GitHub to show the files as they are.
touch dist/phone/.nojekyll

parent=$(git ls-remote "$site" refs/heads/main | cut -f1)
if [ -n "$parent" ]; then git fetch -q --no-tags "$site" "$parent"; fi
export GIT_INDEX_FILE="$(git rev-parse --absolute-git-dir)/phone-index"
rm -f "$GIT_INDEX_FILE"
trap 'rm -f "$GIT_INDEX_FILE"' EXIT
git -c core.autocrlf=false --work-tree=dist/phone add -A -f .
tree=$(git write-tree)
commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "Phone version, $(grep -o -m1 'charts-[0-9a-f]*' dist/phone/sw.js)")
git ls-tree -r --name-only "$commit"
git push "$site" "$commit:refs/heads/main"
