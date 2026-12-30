#!/bin/bash
# Builds the phone version and puts it online: GitHub Pages shows the `gh-pages` branch, which holds only
# the built files. Leaves your files, your index and the branch you are on alone.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
bash phone/build.sh
# Tells GitHub to show the files as they are.
touch dist/phone/.nojekyll

git fetch -q origin
parent=$(git rev-parse -q --verify refs/remotes/origin/gh-pages || true)
export GIT_INDEX_FILE="$(git rev-parse --absolute-git-dir)/phone-index"
rm -f "$GIT_INDEX_FILE"
trap 'rm -f "$GIT_INDEX_FILE"' EXIT
git -c core.autocrlf=false --work-tree=dist/phone add -A -f .
tree=$(git write-tree)
commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "Phone version, $(grep -o -m1 'charts-[0-9a-f]*' dist/phone/sw.js)")
git ls-tree -r --name-only "$commit"
git push origin "$commit:refs/heads/gh-pages"
