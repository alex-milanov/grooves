/**
 * Cap Android: request runtime RECORD_AUDIO (manifest is not enough).
 * After grant, a short getUserMedia unlocks WebView device labels — Cap's
 * WebChromeClient also needs MODIFY_AUDIO_SETTINGS in the manifest or that
 * step throws NotAllowedError even when RECORD_AUDIO is granted.
 */

import { isCapacitorNative } from './capacitor-env';

const micPlugin = () => window.Capacitor?.Plugins?.MicPermission;

/** @type {boolean|null} null = unknown / not Cap */
let grantedCache = null;
let labelsUnlocked = false;

/**
 * @returns {Promise<boolean>} true if mic may be used (or not on Cap)
 */
export const ensureMicPermission = async () => {
  if (!isCapacitorNative()) return true;

  if (grantedCache === true && labelsUnlocked) return true;

  const plugin = micPlugin();
  if (!plugin?.request) {
    console.warn('[mic-permission] MicPermission plugin missing — rebuild/reinstall APK');
    return false;
  }

  try {
    if (grantedCache !== true) {
      const { granted } = await plugin.request();
      grantedCache = !!granted;
      if (!granted) {
        console.warn('[mic-permission] native RECORD_AUDIO not granted');
        return false;
      }
    }

    // Native grant alone often leaves MediaDeviceInfo.label empty until gUM.
    // Cap BridgeWebChromeClient must grant AUDIO_CAPTURE here.
    if (!labelsUnlocked && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        labelsUnlocked = true;
      } catch (gumErr) {
        console.warn(
          '[mic-permission] getUserMedia denied after native grant — check MODIFY_AUDIO_SETTINGS in manifest',
          gumErr,
        );
        return false;
      }
    }
    return true;
  } catch (err) {
    console.warn('[mic-permission] request failed', err);
    return false;
  }
};
