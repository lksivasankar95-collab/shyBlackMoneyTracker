#!/usr/bin/env bash
# Unpacks the ANDROID_SIGNING_KEY secret (made once, kept outside this public repository)
# and refuses any key other than the one pinned in shyblack/android/release-cert.sha256.
set -euo pipefail
DIR="${1:-shyblack/android}"
BUNDLE="$(mktemp)"; trap 'rm -f "$BUNDLE"' EXIT
printf '%s' "$ANDROID_SIGNING_KEY" | tr -d '[:space:]' | base64 --decode > "$BUNDLE"
get() { sed -n "s/^$1=//p" "$BUNDLE"; }
STORE_PASSWORD="$(get storePassword)"; KEY_ALIAS="$(get keyAlias)"; KEY_PASSWORD="$(get keyPassword)"
if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$STORE_PASSWORD"; echo "::add-mask::$KEY_PASSWORD"; fi
get storeBase64 | base64 --decode > "$DIR/app/release-key.jks"
export STORE_PASSWORD
ACTUAL="$(keytool -exportcert -keystore "$DIR/app/release-key.jks" -storepass:env STORE_PASSWORD -alias "$KEY_ALIAS" | sha256sum | cut -d' ' -f1)"
if [ "$ACTUAL" != "$(tr -d '[:space:]' < "$DIR/release-cert.sha256")" ]; then
  echo "::error::ANDROID_SIGNING_KEY is not the pinned release key. Phones could not update the app."
  rm -f "$DIR/app/release-key.jks"; exit 1
fi
printf 'storeFile=release-key.jks\nstorePassword=%s\nkeyAlias=%s\nkeyPassword=%s\n' "$STORE_PASSWORD" "$KEY_ALIAS" "$KEY_PASSWORD" > "$DIR/keystore.properties"
