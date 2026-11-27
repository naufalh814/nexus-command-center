# NEXUS PC Command Center

Full-stack workstation command center built with **React + TypeScript + Tailwind CSS**, **Express + WebSocket**, **SQLite**, an on-demand **Python ML/Media/DB Bridge**, and **Server-Side Gemini AI**, with standalone packaging for **Windows (`.exe`)** and **Android (`.apk`)**.

## Quick Start (Web / Local Workstation)

```bash
npm install
# Create .env with GEMINI_API_KEY="your_key" (optional: NEXUS_ACCESS_TOKEN="your_passcode")
npm run dev
```

Open `http://localhost:3000` and claim your workstation passcode on first launch.

---

## Standalone Packaging Pipeline

### 1. Android Controller App (`nexus-controller.apk`)
Built with **Capacitor** (`capacitor.config.ts`) wrapping `dist/`. When running inside the APK, the app automatically boots in **Remote Hub / Controller Mode** so you can manage one or more Host/Agent PCs over LAN IP, Tailscale IP (`100.x.y.z:3000`), or single-use QR pairing links—with persistent PC node lists and session storage via Capacitor Preferences.

**Requirements:** Android Studio / Android SDK + JDK 17+.

```bash
# Initialize Android project once, then sync & build APK:
npx cap add android
npm run build:apk
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

### 2. Headless Windows Agent (`nexus-agent.exe` + `python_bridge.exe`)
Run NEXUS PC as a zero-dependency background agent on any remote Windows machine (no Node.js, Bun, or Python installation required on the target PC).

**Requirements (on build machine):** [Bun](https://bun.sh) and `pip install pyinstaller`.

```powershell
# Compile standalone backend binary (automatically uses Bun's native bun:sqlite)
bun build --compile server.ts --outfile dist-bin/nexus-agent.exe

# Compile standalone consoleless Python bridge
pyinstaller --noconfirm --clean --distpath dist-bin python_bridge.spec
```

Place `nexus-agent.exe` and `python_bridge.exe` in the same folder on the target Windows PC and launch:

```powershell
.\nexus-agent.exe --headless
```

### 3. Windows Desktop Hub Installer (`nexus-desktop-setup.exe`)
Located in `/desktop`, this lightweight Electron wrapper embeds `dist/`, `nexus-server.exe`, and `python_bridge.exe`, spawns the backend automatically on launch, and provides a Windows **System Tray** menu (**Minimize to Tray**, **Start with Windows**, **Quit**).

```powershell
# One-command full release build on Windows (creates all 3 artifacts in ./dist-bin):
.\scripts\build-releases.ps1
```

Or on Linux / macOS:

```bash
chmod +x scripts/build-releases.sh
./scripts/build-releases.sh
```

**Output Artifacts (`./dist-bin/`):**
1. `nexus-desktop-setup.exe` — Windows Desktop Hub Installer
2. `nexus-agent.exe` (+ `python_bridge.exe`) — Headless Windows Background Agent
3. `nexus-controller.apk` — Android Remote Controller APK
