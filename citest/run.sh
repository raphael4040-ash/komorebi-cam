set -x
sudo chmod 666 /dev/kvm || true
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
export ANDROID_AVD_HOME="$HOME/avd"; mkdir -p "$ANDROID_AVD_HOME"
IMG="system-images;android-34;google_apis;x86_64"
yes | sdkmanager --install emulator "$IMG" > /tmp/sdk.log 2>&1 || tail -20 /tmp/sdk.log
echo no | avdmanager create avd -n t -k "$IMG" -d pixel_6 --force
CFG=$(find "$ANDROID_AVD_HOME" -name config.ini -path "*t.avd*" 2>/dev/null | head -1); echo "$CFG"
sed -i '/hw.camera/d;/hw.lcd/d;/skin/d;/showDeviceFrame/d;/hw.ramSize/d' "$CFG"; printf 'hw.camera.back=virtualscene\nhw.camera.front=emulated\nhw.ramSize=4096\nhw.lcd.width=720\nhw.lcd.height=1520\nhw.lcd.density=300\n' >> "$CFG"
(python3 -m http.server 8123 > /tmp/http.log 2>&1 &)
(emulator -avd t -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -camera-back virtualscene -camera-front emulated > out/emu.log 2>&1 &)
timeout 300 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb devices | grep -q emulator || exit 1
sleep 8
adb reverse tcp:8123 tcp:8123
P=io.github.raphael4040ash.komorebi
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell dumpsys package com.google.android.webview | grep versionName | head -1 | tee out/webview.txt
adb logcat -c
adb shell am start -n $P/.MainActivity
sleep 12
adb exec-out screencap -p > out/00_perm.png
adb shell pm grant $P android.permission.CAMERA
adb shell am force-stop $P; adb shell am start -n $P/.MainActivity; sleep 12
PID=$(adb shell pidof $P)
adb forward tcp:9222 localabstract:webview_devtools_remote_$PID
timeout 420 node citest/drive.mjs > out/drive.txt 2>&1
adb logcat -d | grep -iE "komorebi|CameraX|AndroidRuntime|Camera2|ImageCapture|chromium" | tail -400 > out/logcat.txt
adb shell ls -la /sdcard/Pictures/Komorebi > out/gallery.txt
F=$(adb shell ls /sdcard/Pictures/Komorebi | head -1 | tr -d '\r'); adb pull "/sdcard/Pictures/Komorebi/$F" out/gallery.jpg
adb shell dumpsys media.camera | grep -iE "Device .* is|Client|Camera ID|facing|jpeg|availableStreamConfigurations" | head -60 > out/camera.txt
true
