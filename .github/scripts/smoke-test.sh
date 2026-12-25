#!/usr/bin/env bash
# Installs the APK, turns on the payment alert reader, and checks nothing crashes.
set -euo pipefail
APK="$(ls "$1"/*.apk | head -1)"
PKG="$2"
SERVICE="$PKG/com.shyblack.finance.PaymentNotificationService"

"$ANDROID_HOME"/build-tools/35.0.0/aapt dump badging "$APK" | grep -E "^package|targetSdk|application-label:" || true
adb install -r "$APK"
adb logcat -c
adb shell am start -W -n "$PKG/com.shyblack.finance.MainActivity"
sleep 25
adb shell cmd notification allow_listener "$SERVICE"
sleep 5
adb shell dumpsys notification | grep -i "PaymentNotificationService" | head -3
adb shell dumpsys activity activities | grep -E "ResumedActivity" | head -2
echo "--- page on screen"
# The screen reader dump often fails once or twice on a busy emulator, so retry it.
TEXTS=""
for i in 1 2 3 4 5 6; do
  adb shell uiautomator dump /sdcard/ui.xml 2>&1 | tail -1 || true
  TEXTS="$(adb shell cat /sdcard/ui.xml 2>/dev/null | grep -oE 'text="[^"]+"' | head -12 || true)"
  if echo "$TEXTS" | grep -q "ShyBlack"; then break; fi
  sleep 8
done
echo "$TEXTS"
echo "--- app log"
adb logcat -d | grep -E "FATAL EXCEPTION|ANR in|Capacitor.*(E/|Error)|chromium.*(ERROR|Uncaught)|SecurityException" | head -30 || true
adb shell pidof "$PKG" > /dev/null || { echo "The app is not running any more"; exit 1; }
if adb logcat -d | grep -A3 "FATAL EXCEPTION" | grep -q "$PKG"; then echo "The app crashed"; exit 1; fi
echo "$TEXTS" | grep -q "ShyBlack" || { echo "The first page did not show"; exit 1; }
echo "OK: the app is open and running"
