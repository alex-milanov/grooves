/**
 * Cap Android media-playback foreground service. Missing plugin means the APK
 * was built before background playback — HMR cannot add the native service.
 */

import { isCapacitorAndroid } from './capacitor-env';

const plugin = () => window.Capacitor?.Plugins?.PlaybackService;

export const hasNativePlaybackService = () =>
  isCapacitorAndroid() && typeof plugin()?.start === 'function';

export const requestPlaybackNotifications = async () => {
  if (!hasNativePlaybackService()) return false;
  try {
    const ret = await plugin().requestNotifications();
    return ret?.granted !== false;
  } catch (err) {
    console.warn('[playback-service] notification permission failed', err);
    return false;
  }
};

export const startNativePlaybackService = async (playing = true) => {
  if (!hasNativePlaybackService()) {
    if (isCapacitorAndroid()) {
      console.warn('[playback-service] PlaybackService plugin missing — rebuild/reinstall APK');
    }
    return false;
  }
  try {
    await plugin().start({ playing: !!playing });
    return true;
  } catch (err) {
    console.warn('[playback-service] start failed', err);
    return false;
  }
};

export const updateNativePlaybackService = async (playing = true) => {
  if (!hasNativePlaybackService() || typeof plugin()?.update !== 'function') {
    return startNativePlaybackService(playing);
  }
  try {
    await plugin().update({ playing: !!playing });
    return true;
  } catch (err) {
    console.warn('[playback-service] update failed', err);
    return false;
  }
};

export const stopNativePlaybackService = async () => {
  if (!hasNativePlaybackService()) return;
  try {
    await plugin().stop();
  } catch (err) {
    console.warn('[playback-service] stop failed', err);
  }
};

export const listenNativePlaybackTransport = (handler) => {
  if (!hasNativePlaybackService() || typeof plugin()?.addListener !== 'function') {
    return () => {};
  }
  const pending = plugin().addListener('transport', (event) => {
    handler(event?.action);
  });
  return () => {
    Promise.resolve(pending)
      .then((handle) => handle?.remove?.())
      .catch(() => {});
  };
};
