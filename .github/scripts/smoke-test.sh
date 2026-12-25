#!/usr/bin/env bash
# Installs the test APK, turns on the payment alert reader, and checks nothing crashes.
set -euo pipefail
APK="$1"
PKG=com.shyblack.finance.test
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
adb shell uiautomator dump /sdcard/ui.xml >/dev/null
adb shell cat /sdcard/ui.xml | grep -oE 'text="[^"]+"' | head -12
echo "--- errors"
adb logcat -d | grep -E "FATAL EXCEPTION|AndroidRuntime|Capacitor/Console.*(E|Error)|SecurityException.*$PKG" | head -30 || true
adb shell pidof "$PKG" > /dev/null || { echo "The app is not running any more"; exit 1; }
! adb logcat -d | grep -q "FATAL EXCEPTION.*" || ! adb logcat -d | grep -A3 "FATAL EXCEPTION" | grep -q "$PKG"
