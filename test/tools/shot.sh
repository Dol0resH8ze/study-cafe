#!/bin/bash
# usage: test/tools/shot.sh <url> <out.png> <w> <h> [budget]   e.g. shot.sh "file://$PWD/test/world.html" /tmp/w.png 1400 900
/usr/bin/google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --allow-file-access-from-files \
  --user-data-dir=/tmp/chrome-shot-$$ --window-size=$3,$4 --virtual-time-budget=${5:-4000} --enable-logging=stderr --v=0 --screenshot=$2 "$1" 2>&1 \
  | grep -E "WORLDTEST|MAINTEST|ARCTEST|TEST|Uncaught|Error|error" | grep -v -E "gvt1|fonts.g|Fontconfig|dbus|GPU|gpu|viz|ssl|SharedImage|Vulkan|libva" | head -60
rm -rf /tmp/chrome-shot-$$
