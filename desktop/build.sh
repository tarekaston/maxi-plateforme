#!/usr/bin/env bash
# Construit l'installateur Windows MAXI-Plateforme-Setup-x.y.z.exe (fonctionne sous Linux, sans Wine)
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(node -p "require('./package.json').version")
rm -rf dist
npx electron-builder --win dir --x64
node build/set-icon.mjs "dist/win-unpacked/MAXI Plateforme.exe" build/icon.ico "$VERSION"
(cd build && makensis -V2 -DVERSION="$VERSION" installer.nsi)
ls -lh dist/*.exe
