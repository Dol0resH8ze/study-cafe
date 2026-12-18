#!/bin/bash
# usage: test/tools/drive.sh <scenario> [out.png] [w] [h] [query]
# Runs test/main-real.html#<scenario> in headless Chrome (regenerated from index.html first) and prints the DRIVE log lines.
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
python3 "$ROOT/test/tools/gen-real.py"
OUT=${2:-/tmp/drive-$$.png}; W=${3:-1280}; H=${4:-800}; Q=${5:-}
/usr/bin/google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --allow-file-access-from-files \
  --user-data-dir=/tmp/chrome-drive-$$ --window-size=$W,$H --virtual-time-budget=${VBUDGET:-6000} --enable-logging=stderr --v=0 --screenshot=$OUT "file://$ROOT/test/main-real.html$Q#$1" 2>&1 \
  | grep -E "DRIVE|Uncaught|\[main\]|\[arcade\]|\[mod|TypeError|ReferenceError" | sed -E 's/.*(DRIVE|Uncaught|\[main\]|\[arcade\]|\[mod)/\1/; s/", source.*//' | head -${MAXLINES:-40}
rm -rf /tmp/chrome-drive-$$
