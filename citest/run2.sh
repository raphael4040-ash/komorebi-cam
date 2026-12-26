set -x
sudo chmod 666 /dev/kvm || true
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
export ANDROID_AVD_HOME="$HOME/avd"; mkdir -p "$ANDROID_AVD_HOME" out
B=https://github.com/raphael4040-ash/komorebi-cam/releases
curl -sSL -o old.apk $B/download/apk-4/komorebi-cam.apk; curl -sSL -o new.apk $B/latest/download/komorebi-cam.apk
S=$(ls -d $ANDROID_HOME/build-tools/* | tail -1); for f in old new; do $S/apksigner verify --print-certs $f.apk | grep SHA-256; $S/aapt2 dump badging $f.apk | head -1; done > out/certs.txt
IMG="system-images;android-34;google_apis;x86_64"
yes | sdkmanager --install emulator "$IMG" > /tmp/sdk.log 2>&1
echo no | avdmanager create avd -n t -k "$IMG" -d pixel_6 --force
CFG=$(find "$ANDROID_AVD_HOME" -name config.ini | head -1)
sed -i '/hw.camera/d;/hw.lcd/d;/skin/d;/showDeviceFrame/d;/hw.ramSize/d' "$CFG"; printf 'hw.camera.back=virtualscene\nhw.camera.front=emulated\nhw.ramSize=4096\nhw.lcd.width=720\nhw.lcd.height=1520\nhw.lcd.density=300\n' >> "$CFG"
(emulator -avd t -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -camera-back virtualscene -camera-front emulated > out/emu.log 2>&1 &)
timeout 300 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb devices | grep -q emulator || exit 1
sleep 8; P=io.github.raphael4040ash.komorebi
adb install -r old.apk >> out/certs.txt 2>&1; adb shell pm grant $P android.permission.CAMERA; adb shell am start -n $P/.MainActivity; sleep 15; adb exec-out screencap -p > out/a_old.png
adb shell input tap 360 1213; sleep 14; adb exec-out screencap -p > out/a_old2.png
adb install -r new.apk >> out/certs.txt 2>&1; adb shell dumpsys package $P | grep versionName >> out/certs.txt
adb logcat -c; adb shell am start -n $P/.MainActivity; sleep 12; adb exec-out screencap -p > out/b_new.png
adb shell input tap 360 1213; sleep 14; adb shell input keyevent 25; sleep 14; adb exec-out screencap -p > out/b_new2.png
adb shell input tap 92 1296; sleep 3; adb exec-out screencap -p > out/c_album.png
adb shell input tap 140 760; sleep 3; adb exec-out screencap -p > out/d_view.png
adb shell ls -la /sdcard/Pictures/Komorebi > out/gallery.txt
adb logcat -d | grep -iE "AndroidRuntime|FATAL|ImageCapture: take|chromium" | tail -60 > out/logcat.txt; true
