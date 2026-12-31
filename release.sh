#!/bin/bash
# Builds the download for other PCs into dist/. Run it in Git Bash; it needs what env.sh expects.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
. ./env.sh

# Runs on processors older than this PC's.
export BLOOD_CPU=generic
# Puts Microsoft's C++ runtime into the program. Windows doesn't come with it, so without this people
# would have to install it first.
# The icon too, for the file, the window and the taskbar. A normal build has none.
mkdir -p dist
"$LLVM_DIR/bin/llvm-rc" -fo "$(cygpath -w "$PWD/dist/icon.res")" app/icon.rc
export LINK="libvcruntime.lib \"$(cygpath -w "$PWD/dist/icon.res")\""
# A window program: a double-click opens no console beside it. Its messages don't show in a terminal
# either, so use a normal build for that.
export _LINK_="/subsystem:windows /entry:mainCRTStartup"
# Blood reuses a finished program without noticing that these changed, so releases have their own cache.
export BLOOD_DAEMON=0 BLOOD_CACHE_DIR="$(cygpath -w "$HOME/.cache/bloodcharts-release")"

app=bloodcharts-windows-x86_64.exe
blood pkg fetch
blood test
# A fifth smaller, and as fast.
blood build charts.main --opt s -o "dist/$app"
about=$("$LLVM_DIR/bin/llvm-readobj" --file-headers --coff-imports "dist/$app")
if grep -qi vcruntime <<<"$about" || ! grep -q IMAGE_SUBSYSTEM_WINDOWS_GUI <<<"$about"; then
    echo "dist/$app needs the Visual C++ runtime, or opens a console" >&2
    exit 1
fi
# The program contains parts of Blood, so its license notices go with it.
(cd "$BLOOD_DIR" && cat LICENSE THIRD-PARTY-NOTICES.md UNICODE-LICENSE.txt) > dist/THIRD-PARTY-LICENSES.txt
cp LICENSE dist/LICENSE.txt
cd dist
# No `*` before the name, which is how Windows' sha256sum marks a binary file.
sha256sum "$app" | sed 's/ \*/  /' > SHA256SUMS.txt
ls -l "$app"
cat SHA256SUMS.txt
