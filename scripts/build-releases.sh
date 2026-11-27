#!/usr/bin/env bash
set -euo pipefail

echo "=== NEXUS PC Standalone Release Pipeline ==="
mkdir -p dist-bin

echo "[1/4] Building Vite frontend bundle (dist/)..."
npm run build

echo "[2/4] Building standalone Python bridge (if PyInstaller is installed)..."
if command -v pyinstaller >/dev/null 2>&1; then
  pyinstaller --noconfirm --clean --distpath dist-bin python_bridge.spec
else
  echo "Skipping PyInstaller (not installed: pip install pyinstaller)"
fi

echo "[3/4] Compiling standalone backend binary via Bun..."
if command -v bun >/dev/null 2>&1; then
  bun build --compile server.ts --outfile dist-bin/nexus-server
  # Cross-compile Windows headless agent & server executables
  bun build --compile --target=bun-windows-x64 server.ts --outfile dist-bin/nexus-server.exe
  cp dist-bin/nexus-server.exe dist-bin/nexus-agent.exe
else
  echo "Skipping Bun compile (install Bun from https://bun.sh)"
fi

echo "[4/4] Syncing & building Android Controller APK..."
if [ ! -d "android" ]; then
  npx cap add android
fi
npx cap sync android
if [ -x "android/gradlew" ]; then
  (cd android && ./gradlew assembleDebug)
  if [ -f "android/app/build/outputs/apk/debug/app-debug.apk" ]; then
    cp android/app/build/outputs/apk/debug/app-debug.apk dist-bin/nexus-controller.apk
  fi
else
  echo "Android Gradle wrapper unavailable here; open android/ in Android Studio or run './gradlew assembleDebug'."
fi

echo "=== Done! Generated artifacts in ./dist-bin ==="
ls -lh dist-bin || true
