/**
 * Detect Cap native shell. Prefer Capacitor.isNativePlatform; fall back to
 * bridge globals Cap injects (androidBridge / WEBVIEW_SERVER_URL) when the
 * web bundle's @capacitor/core initializes without seeing native yet.
 */

export const isCapacitorNative = () => {
  if (typeof window === 'undefined') return false;

  try {
    if (window.Capacitor?.isNativePlatform?.() === true) return true;
    if (window.Capacitor?.isNative === true) return true;
    const platform = window.Capacitor?.getPlatform?.();
    if (platform === 'android' || platform === 'ios') return true;
  } catch (_) {
    /* ignore */
  }

  // Native bridge injected before page JS (Document Start Script / HTML inject)
  if (window.androidBridge) return true;
  if (window.webkit?.messageHandlers?.bridge) return true;
  if (typeof window.WEBVIEW_SERVER_URL === 'string' && window.WEBVIEW_SERVER_URL.length > 0) {
    return true;
  }

  return false;
};

/** @returns {'android'|'ios'|'web'|string} */
export const capacitorPlatform = () => {
  if (typeof window === 'undefined') return 'web';
  try {
    const platform = window.Capacitor?.getPlatform?.();
    if (platform) return platform;
  } catch (_) {
    /* ignore */
  }
  if (window.androidBridge) return 'android';
  if (window.webkit?.messageHandlers?.bridge) return 'ios';
  return 'web';
};

export const isCapacitorAndroid = () => capacitorPlatform() === 'android';

export const isCapacitorIos = () => capacitorPlatform() === 'ios';
