/**
 * Cross-platform developer session (web, Cap, later desktop).
 *
 * HMR (`module.hot`) is the live signal. When the HMR server is down the same
 * origin can still run a static build; `?dev=1`, localStorage, or a shell
 * inject (`window.groovesDevMode`) keeps the developer UI on.
 */

export const DEV_MODE_STORAGE_KEY = 'grooves.devMode';
export const DEV_MODE_QUERY_KEY = 'dev';

const parseFlag = (raw) => {
  if (raw == null || raw === '') return null;
  const v = String(raw).trim().toLowerCase();
  if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
  if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  return null;
};

/** Parcel serve injects the HMR runtime; `parcel build` does not. */
export const hasHmrRuntime = () => typeof module !== 'undefined' && !!module.hot;

const readStoredDevMode = () => {
  try {
    return parseFlag(localStorage.getItem(DEV_MODE_STORAGE_KEY));
  } catch (_) {
    return null;
  }
};

const writeStoredDevMode = (on) => {
  try {
    localStorage.setItem(DEV_MODE_STORAGE_KEY, on ? '1' : '0');
  } catch (_) {
    /* ignore */
  }
};

const readQueryDevMode = () => {
  if (typeof window === 'undefined') return null;
  try {
    return parseFlag(new URLSearchParams(window.location.search).get(DEV_MODE_QUERY_KEY));
  } catch (_) {
    return null;
  }
};

const readShellDevMode = () => {
  if (typeof window === 'undefined') return null;
  if (window.groovesDevMode === true) return true;
  if (window.groovesDevMode === false) return false;
  return null;
};

/**
 * Query and shell inject win so a static session can opt in or a production
 * package can force developer UI off. Stored `?dev=0` beats HMR so the
 * production chrome can be previewed on the live server.
 */
export const isDevMode = () => {
  const query = readQueryDevMode();
  if (query != null) return query;
  const shell = readShellDevMode();
  if (shell != null) return shell;
  const stored = readStoredDevMode();
  if (stored != null) return stored;
  return hasHmrRuntime();
};

/**
 * Apply `?dev=` then remember HMR on this origin. Strip the query so reloads
 * keep the stored flag without leaving `dev` in the URL.
 */
export const rememberDevModeFromLocation = () => {
  if (typeof window === 'undefined') return;

  const query = readQueryDevMode();
  if (query != null) {
    writeStoredDevMode(query);
    try {
      const params = new URLSearchParams(window.location.search);
      const kept = new URLSearchParams();
      params.forEach((value, key) => {
        if (key !== DEV_MODE_QUERY_KEY) kept.append(key, value);
      });
      const q = kept.toString();
      const clean = `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', clean);
    } catch (_) {
      /* ignore */
    }
    return;
  }

  // First HMR visit on this origin — remember so a later static load keeps UI.
  if (hasHmrRuntime() && readStoredDevMode() == null) writeStoredDevMode(true);
};
