import { Capacitor } from '@capacitor/core';

export function isMobileApp(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // Fallback below when Capacitor runtime is absent
  }
  if (typeof window !== 'undefined') {
    if (window.location.protocol === 'capacitor:') return true;
    const params = new URLSearchParams(window.location.search);
    if (params.get('controller') === '1') return true;
  }
  return false;
}

export function isDesktopApp(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as { __NEXUS_DESKTOP__?: boolean }).__NEXUS_DESKTOP__);
}

export function getPlatformLabel(): 'android-apk' | 'desktop-app' | 'web' {
  if (isMobileApp()) return 'android-apk';
  if (isDesktopApp()) return 'desktop-app';
  return 'web';
}
