#!/usr/bin/env bash
# On Linux, run BASE_PATH=/ npm run build before this script.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Set ANDROID_HOME}}"
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
[[ -f "$platform" && -x "$tools/aapt2" ]] || { echo 'Install Android SDK Platform 35 and Build Tools 35.0.0.' >&2; exit 1; }
node -e 'if (require("fs").readFileSync("dist/index.html", "utf8").indexOf("src=\"/assets/") === -1) throw Error("Build dist with BASE_PATH=/")'
mkdir -p android/build
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp"/{generated,classes,assets/www}
cp -R dist/. "$tmp/assets/www/"
"$tools/aapt2" compile --dir android/res -o "$tmp/compiled.zip"
"$tools/aapt2" link --manifest android/AndroidManifest.xml -I "$platform" \
  --java "$tmp/generated" -o "$tmp/MyDay.apk" "$tmp/compiled.zip"
mapfile -d '' sources < <(find android/src "$tmp/generated" -type f -name '*.java' -print0)
javac --release 8 -encoding UTF-8 -classpath "$platform" -d "$tmp/classes" "${sources[@]}"
jar cf "$tmp/code.jar" -C "$tmp/classes" .
"$tools/d8" --release --lib "$platform" --min-api 26 --output "$tmp" "$tmp/code.jar"
# Keep every file byte-for-byte, including Vite chunks with leading underscores.
(cd "$tmp" && zip -q -X -r MyDay.apk classes*.dex assets)
out=android/build/MyDay-unsigned.apk
"$tools/zipalign" -f 4 "$tmp/MyDay.apk" "$out"
"$tools/zipalign" -c 4 "$out"
unzip -tqq "$out"
unzip -q "$out" 'assets/www/*' -d "$tmp/extracted"
diff -qr dist "$tmp/extracted/assets/www"
"$tools/aapt" dump badging "$out" | sed -n '/^package:/p;/^launchable-activity:/p;/^targetSdkVersion:/p'
(cd android/build && sha256sum MyDay-unsigned.apk | tee MyDay-unsigned.apk.sha256)
