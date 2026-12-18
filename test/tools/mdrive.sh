#!/bin/bash
# usage: test/tools/mdrive.sh <scenario> <out.png> <w> <h> [query]  -- phone-sized iframe (headless windows can't go under 500px)
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
python3 "$ROOT/test/tools/gen-real.py"
OUT=$2; W=$3; H=$4; Q=${5:-}
SRC=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote('main-real.html$Q#$1',safe=''))")
/usr/bin/google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --allow-file-access-from-files \
  --user-data-dir=/tmp/chrome-mdrive-$$ --window-size=$(( W < 500 ? 500 : W )),$H --virtual-time-budget=6000 --enable-logging=stderr --v=0 --screenshot=$OUT "file://$ROOT/test/frame.html?w=$W&h=$H&src=$SRC" 2>&1 \
  | grep -E "DRIVE|Uncaught|\[main\]|\[arcade\]|\[mod|TypeError|ReferenceError" | sed -E 's/.*(DRIVE|Uncaught|\[main\]|\[arcade\]|\[mod)/\1/; s/", source.*//' | head -30
rm -rf /tmp/chrome-mdrive-$$
python3 -c "from PIL import Image; im=Image.open('$OUT'); im.crop((0,0,$W,$H)).save('$OUT')"
