# Puts Blood and LLVM on the PATH of this Git Bash window: . ./env.sh
# If yours are somewhere else, set BLOOD_DIR and LLVM_DIR first.
: "${BLOOD_DIR:=$HOME/tools/blood-0.0.25}"
: "${LLVM_DIR:=$HOME/tools/llvm-23.1.7/LLVM}"
export PATH="$BLOOD_DIR/bin:$LLVM_DIR/bin:$PATH"
export BLOOD_CC="$(cygpath -w "$LLVM_DIR/bin/clang.exe")"
