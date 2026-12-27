/**
 * Cap Android save/share. Missing plugin means the APK was built before
 * native downloads — HMR cannot add the picker or share sheet.
 */

import { isCapacitorAndroid } from './capacitor-env';

const CHUNK_BYTES = 256 * 1024;

const plugin = () => window.Capacitor?.Plugins?.SaveFile;

export const hasNativeSaveFile = () =>
  isCapacitorAndroid() && typeof plugin()?.finish === 'function';

const mimeFromFilename = (filename) => {
  const name = String(filename || '').toLowerCase();
  if (name.endsWith('.zip') || name.endsWith('.dawproject') || name.endsWith('.multisample')) {
    return 'application/zip';
  }
  if (name.endsWith('.yml') || name.endsWith('.yaml')) return 'text/yaml';
  if (name.endsWith('.mid') || name.endsWith('.midi')) return 'audio/midi';
  return 'application/octet-stream';
};

const bytesToBase64 = (bytes) => {
  const slice = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += slice) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + slice));
  }
  return btoa(binary);
};

const streamNativeBlob = async (blob, filename) => {
  const native = plugin();
  await native.begin({ filename });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
    const chunk = bytes.subarray(offset, offset + CHUNK_BYTES);
    await native.append({ data: bytesToBase64(chunk) });
  }
};

/**
 * Stream a blob to the native cache, then save or share it.
 * @param {'save'|'share'} [action]
 * @returns {Promise<{ saved: boolean, cancelled?: boolean, shared?: boolean, uri?: string }>}
 */
export const exportNativeBlob = async (blob, filename, action = 'save') => {
  if (!hasNativeSaveFile()) {
    throw new Error('SaveFile plugin missing — rebuild/reinstall APK');
  }
  const native = plugin();
  const mimeType = mimeFromFilename(filename);
  try {
    await streamNativeBlob(blob, filename);
    return await native.finish({ filename, mimeType, action });
  } catch (err) {
    try {
      await native.cancel();
    } catch (_) {
      /* ignore */
    }
    throw err;
  }
};

export const saveNativeBlob = (blob, filename) => exportNativeBlob(blob, filename, 'save');

export const shareNativeBlob = (blob, filename) => exportNativeBlob(blob, filename, 'share');
