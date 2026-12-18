#!/bin/bash
# usage: test/tools/regress.sh [scenario ...]   -- runs the main-drive scenarios and prints one line each (OK / FAIL)
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
python3 "$ROOT/test/tools/gen-real.py"
LIST=${*:-"sit grace vend snack arcade card dmbot dm order brew cup counter logoff focus game ghost room creator zoom rain cats catpet catseat eat gift react streak shop wb offrace offmany smooth zombie zkill"}
fails=0
for s in $LIST; do
  out=$(MAXLINES=200 "$ROOT/test/tools/drive.sh" "$s" /tmp/regress-$s.png 2>&1)
  if echo "$out" | grep -q "DRIVE ok" && ! echo "$out" | grep -qE "DRIVE fail|Uncaught|TypeError|ReferenceError|\[main\]|\[mod"; then echo "OK   $s"; else echo "FAIL $s"; echo "$out" | grep -E "fail|Uncaught|Error|\[main\]|\[mod" | head -5 | sed 's/^/     /'; fails=$((fails+1)); fi
done
echo "failures: $fails"
