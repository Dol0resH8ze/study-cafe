#!/bin/bash
# usage: test/tools/voice-tests.sh   -- every voice chat check (owner: VOICE agent): the headless #voice* scenarios
# in test/drive-voice.js, then the real two-browser WebRTC test over both signaling transports.
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
fails=0
for s in voice voicemic voicerange voicecard; do
  out=$(VBUDGET=8000 MAXLINES=200 "$ROOT/test/tools/drive.sh" "$s" /tmp/voice-$s.png 2>&1)
  n=$(echo "$out" | grep -c "DRIVE pass")
  if echo "$out" | grep -q "DRIVE voice-all-pass" && ! echo "$out" | grep -qE "DRIVE fail|Uncaught|TypeError|ReferenceError|\[main\]|\[mod"; then echo "OK   $s ($n checks)"
  else echo "FAIL $s"; echo "$out" | grep -E "fail|Uncaught|Error|\[main\]|\[mod" | head -5 | sed 's/^/     /'; fails=$((fails+1)); fi
done
for t in broadcast supabase; do
  out=$(timeout 200 node "$ROOT/test/tools/voice-rtc.mjs" $t 2>&1)
  if echo "$out" | grep -q "voice-rtc: all passed"; then echo "OK   rtc-$t ($(echo "$out" | grep -c '^PASS') checks)"
  else echo "FAIL rtc-$t"; echo "$out" | grep -E "^FAIL|log " | head -6 | sed 's/^/     /'; fails=$((fails+1)); fi
done
echo "voice failures: $fails"
