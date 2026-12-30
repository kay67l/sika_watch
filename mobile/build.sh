#!/bin/sh
# Builds the installable Android app: dist/sika-watch-<version>.apk
#   KEYSTORE=/path/sika-watch.jks KEYPASS_FILE=/path/password.txt sh build.sh
# Needs: java 17+, aapt2, zipalign, apksigner (apt install aapt zipalign apksigner), and in $TOOLS (default ~/.sika-tools):
#   r8.jar       https://storage.googleapis.com/r8-releases/raw/8.13.19/r8.jar
#   android.jar  android-all 16-robolectric-13921718 from Maven Central (the Android 16 classes)
#   android-res.jar  android-all 14-robolectric-10818077 (its resource table, which this aapt2 can read)
set -eu
cd "$(dirname "$0")"
TOOLS=${TOOLS:-$HOME/.sika-tools}; OUT=build; rm -rf $OUT; mkdir -p $OUT/classes $OUT/assets $OUT/gen dist
NAME=$(sed -n "s/^ *version: '\(.*\)'.*/\1/p" app/config.js); CODE=$(sed -n "s/^ *versionCode: \([0-9]*\).*/\1/p" app/config.js)
cp -r app $OUT/assets/app; cp backend.txt $OUT/assets/backend.txt
aapt2 compile --dir android/res -o $OUT/res.zip
aapt2 link -I "$TOOLS/android-res.jar" --manifest android/AndroidManifest.xml --min-sdk-version 26 --target-sdk-version 36 --version-code "$CODE" --version-name "$NAME" -A $OUT/assets --java $OUT/gen -o $OUT/app.apk $OUT/res.zip
javac -nowarn -Xlint:-options -source 11 -target 11 -encoding UTF-8 -cp "$TOOLS/android.jar" -d $OUT/classes $(find android/java $OUT/gen -name '*.java')
java -cp "$TOOLS/r8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib "$TOOLS/android.jar" --lib "${JAVA_HOME:-$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")}" --output $OUT $(find $OUT/classes -name '*.class')
(cd $OUT && zip -q -X app.apk classes.dex); zipalign -f 4 $OUT/app.apk $OUT/aligned.apk
apksigner sign --ks "$KEYSTORE" --ks-pass "file:$KEYPASS_FILE" --out "dist/sika-watch-$NAME.apk" $OUT/aligned.apk
apksigner verify --min-sdk-version 26 "dist/sika-watch-$NAME.apk"
ls -l dist/*.apk; sha256sum "dist/sika-watch-$NAME.apk"
