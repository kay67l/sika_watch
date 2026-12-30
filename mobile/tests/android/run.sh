#!/bin/sh
# Runs the Android code (not the screens) on the JVM with Robolectric. Run build.sh first.
#   MVN_ARGS="-s settings.xml" sh tests/android/run.sh
set -eu; cd "$(dirname "$0")/../.."; R=$PWD
rm -rf build/src tests/android/target; mkdir -p build/src tests/android/src/test/resources/com/android/tools; cp -r android/java/com build/gen/com build/src/ 2>/dev/null || { cp -r android/java/com build/src/; cp -r build/gen/com build/src/; }
printf 'android_merged_assets=%s\nandroid_merged_manifest=%s\nandroid_resource_apk=%s\nandroid_custom_package=com.adwenworks.sikawatch\n' "$R/build/assets" "$R/android/AndroidManifest.xml" "$R/build/app.apk" > tests/android/src/test/resources/com/android/tools/test_config.properties
cd tests/android; for v in 26 36; do mvn -q -B ${MVN_ARGS:-} -Dsdk=$v test; echo "Android API $v: passed"; done
