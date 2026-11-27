$ErrorActionPreference = "Stop"

function Invoke-Checked {
    param(
        [string]$Label,
        [scriptblock]$Command
    )
    Write-Host $Label -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "Step failed ($Label) with exit code $LASTEXITCODE"
    }
}

Write-Host "=== NEXUS PC Standalone Release Pipeline (Windows + Android) ===" -ForegroundColor Green

New-Item -ItemType Directory -Force -Path "dist-bin" | Out-Null

Invoke-Checked "[1/5] Building Vite frontend bundle (dist/)..." {
    npm run build
}

if (-not (Get-Command pyinstaller -ErrorAction SilentlyContinue)) {
    throw "PyInstaller is required to build python_bridge.exe. Install with: pip install pyinstaller"
}
Invoke-Checked "[2/5] Compiling python_bridge.exe via PyInstaller..." {
    pyinstaller --noconfirm --clean --distpath dist-bin python_bridge.spec
}

if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
    throw "Bun is required to compile standalone Windows binaries. Install from https://bun.sh"
}
Invoke-Checked "[3/5] Compiling standalone nexus-server.exe & nexus-agent.exe via Bun..." {
    bun build --compile server.ts --outfile dist-bin/nexus-server.exe
    Copy-Item dist-bin/nexus-server.exe dist-bin/nexus-agent.exe -Force

    $csc = Get-ChildItem "C:\Windows\Microsoft.NET\Framework64" -Recurse -Filter "csc.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
    if (-not $csc) { $csc = Get-ChildItem "C:\Windows\Microsoft.NET\Framework" -Recurse -Filter "csc.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1 }
    if ($csc) {
        & $csc.FullName /target:exe /out:"dist-bin/xdotool.exe" /optimize+ /nologo "tools/shims/xdotool.cs"
        & $csc.FullName /target:exe /out:"dist-bin/scrot.exe" /optimize+ /nologo /r:System.Drawing.dll /r:System.Windows.Forms.dll "tools/shims/scrot.cs"
    }
}

if (Test-Path "desktop/package.json") {
    Push-Location desktop
    try {
        if (-not (Test-Path "node_modules")) {
            Invoke-Checked "[4/5] Installing Electron desktop dependencies..." {
                npm install
            }
        }
        Invoke-Checked "[4/5] Packaging Desktop Hub installer (nexus-desktop-setup.exe)..." {
            npm run build:win
        }
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path "android")) {
    Invoke-Checked "[5/5] Adding Capacitor Android project..." {
        npx cap add android
    }
}
Invoke-Checked "[5/5] Syncing web bundle into Capacitor Android..." {
    npx cap sync android
}

if (Test-Path "android/gradlew.bat") {
    Push-Location android
    try {
        Invoke-Checked "[5/5] Compiling Android Debug APK via Gradle..." {
            .\gradlew.bat assembleDebug
        }
    } finally {
        Pop-Location
    }
    $apkPath = "android/app/build/outputs/apk/debug/app-debug.apk"
    if (Test-Path $apkPath) {
        Copy-Item $apkPath "dist-bin/nexus-controller.apk" -Force
    } else {
        throw "Expected APK not found at $apkPath"
    }
} else {
    Write-Warning "Android Gradle wrapper not ready; open 'android/' in Android Studio to finish building."
}

Write-Host "=== Build Complete! Artifacts in ./dist-bin ===" -ForegroundColor Green
Get-ChildItem dist-bin
