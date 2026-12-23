#!/bin/bash
# Opens the app on a virtual phone, plays the sample, and saves pictures of each step.
mkdir -p shots; adb install -r Gadget-Studio.apk; adb logcat -c
tap() { for i in 1 2 3 4 5 6 7 8; do adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; b=$(adb shell cat /sdcard/u.xml | tr '>' '\n' | grep -E "(text|content-desc)=\"$1\"" | grep -oE '\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]' | tail -1 | tr '][,' '   '); if [ -n "$b" ]; then set -- "$1" $b; adb shell input tap $((($2+$4)/2)) $((($3+$5)/2)); return 0; fi; sleep 3; done; echo "NOT FOUND: $1"; return 1; }
shot() { adb exec-out screencap -p > "shots/$1.png"; adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; echo "STATE $1: $(adb shell cat /sdcard/u.xml | grep -oE '"[0-9]+:[0-9]+ / [0-9]+:[0-9]+"|"Clip [0-9]+ of [0-9]+"' | tr '\n' ' ')"; }
adb shell am start -W -n com.gaylonsgadgets.studio/.MainActivity; sleep 12; shot 1-home
tap "Try the sample" || exit 1; sleep 14; shot 2-editor
tap "Angles"; sleep 5; tap "Play"; sleep 6; shot 3-playing; sleep 5; shot 4-later; tap "Pause"; sleep 2
tap "Zoom"; sleep 4; shot 5-zoom; tap "Close"; tap "Send"; sleep 3; tap "Save to Drive"; sleep 6; shot 6-save; adb shell input keyevent 4; sleep 2
adb shell am force-stop com.gaylonsgadgets.studio; adb shell am start -W -n com.gaylonsgadgets.studio/.MainActivity; sleep 8; shot 7-saved
adb logcat -d | grep -E "chromium|AndroidRuntime|MediaCodec.*(rror|ail)" | grep -v "chromium: \[INFO:var" | tail -40 > shots/log.txt; cat shots/log.txt
set +x; sudo apt-get install -y -q imagemagick >/dev/null 2>&1; convert shots/*.png -resize x760 +append -quality 62 shots/all.jpg; echo "=====PIC"; base64 -w 3000 shots/all.jpg; echo "=====END"
! grep -q "FATAL EXCEPTION" shots/log.txt
