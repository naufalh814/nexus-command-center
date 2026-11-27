# -*- mode: python ; coding: utf-8 -*-

a = Analysis(
    ['python_bridge.py'],
    pathex=[],
    binaries=[],
    datas=[],
    hiddenimports=['csv', 'hashlib', 'json', 'pathlib', 'importlib.util', 'subprocess', 'urllib.parse'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['tkinter'],
    noarchive=False,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='python_bridge',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
)
