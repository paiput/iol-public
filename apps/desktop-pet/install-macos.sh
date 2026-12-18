#!/bin/sh
set -eu
cd "$(dirname "$0")"
test -f node_modules/@iol/crypto-mcp/dist/index.js
if [ "${1:-}" = --package ]; then
  archive=${2:?Pass the destination ZIP path}
  test "$(uname -m)" = arm64
  stage=$(mktemp -d)
  trap 'rm -rf "$stage"' EXIT
  app="$stage/Tori.app"
  export TORI_PORTABLE=1
  export RUSTFLAGS="--remap-path-prefix=$HOME=/build --remap-path-prefix=$PWD=/src"
else
  app="$HOME/Applications/IOL Pet.app"
fi
cargo build --release
contents="$app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources/Fonts"
install -m 755 "${CARGO_TARGET_DIR:-target}/release/iol-pet" "$contents/MacOS/iol-pet"
install -m 644 assets/Barlow-Regular.ttf assets/Barlow-SemiBold.ttf "$contents/Resources/Fonts/"
install -m 644 assets/OFL.txt "$contents/Resources/"
plist="$contents/Info.plist"
plutil -create xml1 "$plist"
plutil -insert CFBundleIdentifier -string ar.com.iol.desktop-pet "$plist"
plutil -insert CFBundleExecutable -string iol-pet "$plist"
plutil -insert CFBundleName -string "IOL Pet" "$plist"
plutil -insert CFBundlePackageType -string APPL "$plist"
plutil -insert CFBundleVersion -string 1 "$plist"
plutil -insert ATSApplicationFontsPath -string Fonts "$plist"
plutil -insert LSUIElement -bool true "$plist"
plutil -insert NSMicrophoneUsageDescription -string "Para escucharte mientras mantenés presionado el atajo de voz." "$plist"
plutil -insert NSSpeechRecognitionUsageDescription -string "Para convertir tus pedidos de alertas y simulaciones en texto." "$plist"
plutil -insert NSCameraUsageDescription -string "Para mostrarte la cámara y reconocer tus gestos al simular compras y ventas." "$plist"
plutil -insert NSHighResolutionCapable -bool true "$plist"
if [ "${1:-}" = --package ]; then
  plutil -replace CFBundleName -string "Tori" "$plist"
  plutil -insert LSMinimumSystemVersion -string 14.0 "$plist"
  plutil -insert CFBundleShortVersionString -string "0.1.0" "$plist"
  runtime=$(node -p process.execPath)
  test "$(file -b "$runtime" | grep -c arm64)" = 1
  if otool -L "$runtime" | tail -n +2 | grep -Ev '^[[:space:]]+(/usr/lib/|/System/Library/)' ; then
    echo "Use a standalone Node distribution." >&2
    exit 1
  fi
  install -m 755 "$runtime" "$contents/MacOS/node"
  install -m 644 "$(dirname "$runtime")/../LICENSE" "$contents/Resources/Node-LICENSE.txt"
  pnpm dlx esbuild@0.28.2 node_modules/@iol/crypto-mcp/dist/index.js \
    --platform=node --format=esm --bundle --minify --target=node24 --legal-comments=external \
    '--banner:js=import {createRequire as requireFrom} from "node:module";const require = requireFrom(import.meta.url);' \
    --outfile="$contents/Resources/market.mjs"
  if grep -aFl "$HOME/" "$contents/MacOS/iol-pet" "$contents/Resources/market.mjs" "$plist"; then
    echo "The package contains local build paths." >&2
    exit 1
  fi
  codesign --verify --strict "$contents/MacOS/node"
  codesign --force --sign - "$app"
  codesign --verify --deep --strict "$app"
  ditto -c -k --keepParent --norsrc "$app" "$archive"
  shasum -a 256 "$archive"
  exit 0
fi
plutil -insert LSEnvironment -dictionary "$plist"
node_dir=$(dirname "$(node -p process.execPath)")
plutil -insert LSEnvironment.PATH -string "$node_dir:/usr/bin:/bin" "$plist"
key_file="${IOL_MCP_HTTP_KEY_FILE:-$HOME/.config/iol/crypto-mcp/pet.env}"
if [ -f "$key_file" ]; then
  plutil -insert LSEnvironment.IOL_MCP_HTTP_KEY_FILE -string "$key_file" "$plist"
fi
if [ -f "${IOL_MCP_FAVORITES_KEY_FILE:-}" ]; then
  plutil -insert LSEnvironment.IOL_MCP_FAVORITES_KEY_FILE -string "$IOL_MCP_FAVORITES_KEY_FILE" "$plist"
fi
if [ -f "${IOL_MCP_PURCHASES_KEY_FILE:-}" ]; then
  plutil -insert LSEnvironment.IOL_MCP_PURCHASES_KEY_FILE -string "$IOL_MCP_PURCHASES_KEY_FILE" "$plist"
fi
codesign --force --sign - "$app"
lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
"$lsregister" -f "$app"
