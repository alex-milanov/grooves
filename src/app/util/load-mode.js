/**
 * Cap load mode: bundled static assets vs Parcel HMR URL.
 *
 * This is the Cap load source, not developer UI — see `dev-mode.js` (`isDevMode`).
 * HMR→static: KeepInWebView.loadStatic recreates Activity with server.url stripped.
 * Static→HMR: KeepInWebView.navigate to the stored Parcel URL (native prefs).
 */

import { isCapacitorAndroid } from './capacitor-env';

export const HMR_URL_STORAGE_KEY = 'grooves.hmrUrl';
export const HMR_URL_QUERY_KEY = 'groovesHmr';
/** Cap live-reload Parcel HTTP port (`bin/start.sh`). Desktop HTTPS stays on 37852. */
export const DEFAULT_HMR_PORT = 37853;

/** Cap Android default local origin (server.androidScheme https + hostname localhost). */
export const CAP_STATIC_URL = 'https://localhost/';

/** KeepInWebView is Android-only in this slice; iOS HMR toggle comes later. */
export const canToggleLoadMode = () => isCapacitorAndroid();

const isLoopbackHost = (hostname) =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';

/**
 * Packaged Cap WebView is `https://localhost/` (androidScheme).
 * Cap HMR via adb reverse is `http://127.0.0.1:37853/` (or localhost) — also loopback,
 * so we must not treat all loopback as static.
 *
 * @returns {'dev'|'static'}
 */
export const resolveLoadMode = () => {
  if (typeof window === 'undefined') return 'static';
  try {
    const { hostname, protocol } = window.location;
    if (protocol === 'capacitor:') return 'static';
    // Bundled Cap origin only (not Parcel on http://127.0.0.1:port)
    if (isLoopbackHost(hostname) && protocol === 'https:') return 'static';
    if (protocol === 'http:' || protocol === 'https:') return 'dev';
  } catch (_) {
    /* ignore */
  }
  return 'static';
};

export const isHmrLoadMode = () => resolveLoadMode() === 'dev';

export const readStoredHmrUrl = () => {
  try {
    const raw = localStorage.getItem(HMR_URL_STORAGE_KEY);
    if (!raw) return '';
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.href;
  } catch (_) {
    return '';
  }
};

export const writeStoredHmrUrl = (url) => {
  try {
    if (!url) {
      localStorage.removeItem(HMR_URL_STORAGE_KEY);
      keepInWebView()?.setHmrUrl?.({ url: '' });
      return;
    }
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
    const normalized = `${u.origin}/`;
    localStorage.setItem(HMR_URL_STORAGE_KEY, normalized);
    keepInWebView()?.setHmrUrl?.({ url: normalized });
  } catch (_) {
    /* ignore */
  }
};

const keepInWebView = () => window.Capacitor?.Plugins?.KeepInWebView;

const fetchNativeHmrUrl = async () => {
  const plugin = keepInWebView();
  if (!plugin?.getHmrUrl) return '';
  try {
    const ret = await plugin.getHmrUrl();
    const url = ret?.url || '';
    if (url) writeStoredHmrUrl(url);
    return url;
  } catch (_) {
    return '';
  }
};

/** Resolve HMR URL: localStorage → native prefs → current origin if on HMR. */
export const resolveHmrUrl = async () => {
  const stored = readStoredHmrUrl();
  if (stored) return stored;
  const native = await fetchNativeHmrUrl();
  if (native) return native;
  if (isHmrLoadMode()) {
    try {
      return `${window.location.origin}/`;
    } catch (_) {
      /* ignore */
    }
  }
  return '';
};

/** Pull HMR URL from native prefs (survives origin change) + remember LAN origin. */
export const rememberHmrUrlFromLocation = () => {
  if (!canToggleLoadMode()) return;

  fetchNativeHmrUrl();

  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get(HMR_URL_QUERY_KEY);
    if (fromQuery) {
      writeStoredHmrUrl(fromQuery);
      params.delete(HMR_URL_QUERY_KEY);
      const q = params.toString();
      const clean = `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', clean);
    }
  } catch (_) {
    /* ignore */
  }

  if (!isHmrLoadMode()) return;
  try {
    writeStoredHmrUrl(`${window.location.origin}/`);
  } catch (_) {
    /* ignore */
  }
};

export const getHmrUrl = () => {
  const stored = readStoredHmrUrl();
  if (stored) return stored;
  if (isHmrLoadMode()) {
    try {
      return `${window.location.origin}/`;
    } catch (_) {
      /* ignore */
    }
  }
  return '';
};

export const getStaticUrl = () => CAP_STATIC_URL;

/**
 * Flip between Parcel HMR and Cap bundled assets.
 * @returns {Promise<{ok: boolean, reason?: string, mode?: 'dev'|'static'}>}
 */
export const toggleLoadMode = async () => {
  if (!canToggleLoadMode()) {
    return { ok: false, reason: 'Load mode toggle is only available in the Cap native shell' };
  }

  const plugin = keepInWebView();

  if (!plugin) {
    return {
      ok: false,
      reason: 'Cap KeepInWebView plugin missing — rebuild/reinstall the Android app',
    };
  }

  if (isHmrLoadMode()) {
    const hmr = (await resolveHmrUrl()) || getHmrUrl();
    if (hmr) writeStoredHmrUrl(hmr);
    try {
      await plugin.loadStatic({ hmrUrl: hmr || '' });
      return { ok: true, mode: 'static' };
    } catch (err) {
      return { ok: false, reason: `Switch to static failed: ${err?.message || err}` };
    }
  }

  const hmr = await resolveHmrUrl();
  if (!hmr) {
    return {
      ok: false,
      reason: `Set an HMR URL in Settings → Session (e.g. http://192.168.x.x:${DEFAULT_HMR_PORT}/)`,
    };
  }
  try {
    await plugin.navigate({ url: hmr });
    return { ok: true, mode: 'dev' };
  } catch (err) {
    return { ok: false, reason: `Switch to HMR failed: ${err?.message || err}` };
  }
};
