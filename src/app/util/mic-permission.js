/**
 * Cap mic permission. Android requests runtime RECORD_AUDIO (manifest is not enough).
 * iOS relies on NSMicrophoneUsageDescription + WKWebView getUserMedia.
 * Device labels stay empty until a real getUserMedia; do not probe with
 * `{ audio: true }` at boot — Chromium defaults enable call processing and
 * can leave the phone in MODE_IN_COMMUNICATION, which breaks USB headset playback.
 */

import { isCapacitorAndroid, isCapacitorIos, isCapacitorNative } from './capacitor-env';

const micPlugin = () => window.Capacitor?.Plugins?.MicPermission;

/** @type {boolean|null} null = unknown / not Cap */
let grantedCache = null;

/** Restore media playback routing after permission prompts or capture. */
export const restoreNormalAudioMode = async () => {
  if (!isCapacitorAndroid()) return;
  try {
    await micPlugin()?.setNormalMode?.();
  } catch (err) {
    console.warn('[mic-permission] setNormalMode failed', err);
  }
};

/**
 * @returns {Promise<boolean>} true if mic may be used (or not on Cap)
 */
export const ensureMicPermission = async () => {
  if (!isCapacitorNative()) return true;
  // iOS: WKWebView prompts from NSMicrophoneUsageDescription; no Java plugin.
  if (isCapacitorIos()) return true;

  if (grantedCache === true) return true;

  const plugin = micPlugin();
  if (!plugin?.request) {
    console.warn('[mic-permission] MicPermission plugin missing — rebuild/reinstall APK');
    return false;
  }

  try {
    const { granted } = await plugin.request();
    grantedCache = !!granted;
    if (!granted) {
      console.warn('[mic-permission] native RECORD_AUDIO not granted');
      return false;
    }
    await restoreNormalAudioMode();
    return true;
  } catch (err) {
    console.warn('[mic-permission] request failed', err);
    return false;
  }
};
