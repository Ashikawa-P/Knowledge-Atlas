#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_PLATFORM:-${ANDROID_HOME:-/tmp/atlas-sdk}/platforms/android-35}/android.jar"
BT="${ANDROID_BUILD_TOOLS:-${ANDROID_HOME:-/tmp/atlas-sdk}/build-tools/35.0.0}"
ECJ="${ECJ_JAR:-/tmp/atlas-sdk/ecj.jar}"
rm -rf build/classes build/dex; mkdir -p build/classes build/dex
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -I "$SDK" --manifest AndroidManifest.xml -A assets -o build/base.apk build/res.zip
java -jar "$ECJ" -8 -proc:none -cp "$SDK" -d build/classes $(find src -name '*.java')
"$BT/d8" --lib "$SDK" --min-api 26 --output build/dex $(find build/classes -name '*.class')
(cd build/dex && zip -q ../base.apk classes*.dex)
"$BT/zipalign" -f 4 build/base.apk build/aligned.apk
KEY="${ATLAS_KEYSTORE:-signing/atlas-debug.keystore}"
if [[ ! -f "$KEY" ]]; then keytool -genkeypair -keystore "$KEY" -storepass android -keypass android -alias atlas -dname 'CN=Kanji Atlas Android Debug' -keyalg RSA -keysize 2048 -validity 10000; fi
"$BT/apksigner" sign --ks "$KEY" --ks-pass pass:android --out ../Knowledge_Atlas_v1.0.0_Android.apk build/aligned.apk
"$BT/apksigner" verify --verbose --print-certs ../Knowledge_Atlas_v1.0.0_Android.apk
