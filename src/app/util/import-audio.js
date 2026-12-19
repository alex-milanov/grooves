/** Decode OS audio files into the session sample map under the `imported` kit. */

import { context, resume, samples } from '../services/audio';
import { IMPORTED_KIT } from './library';

export { IMPORTED_KIT };

const AUDIO_EXT = /\.(wav|mp3|ogg|oga|flac|aac|m4a|aiff|aif|opus|webm)$/i;

export const isAudioFile = (file) => {
  if (!file) return false;
  const type = String(file.type || '').toLowerCase();
  if (type.startsWith('audio/')) return true;
  return AUDIO_EXT.test(file.name || '');
};

export const audioFilesFromList = (fileList) => Array.from(fileList ?? []).filter(isAudioFile);

export const dataTransferHasFiles = (dt) => Array.from(dt?.types ?? []).includes('Files');

const sanitizeLeafName = (name) => {
  const raw = String(name || 'sample');
  const dot = raw.lastIndexOf('.');
  const stemSrc = dot > 0 ? raw.slice(0, dot) : raw;
  const extSrc = dot > 0 ? raw.slice(dot) : '';
  const stem =
    stemSrc
      .replace(/[^\w.-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 48) || 'sample';
  const ext = extSrc.toLowerCase().replace(/[^\w.]/g, '');
  return `${stem}${ext}`;
};

/** Unique `imported` leaf: keep the sanitized filename, suffix `_2` on collision. */
export const uniqueImportedName = (fileName) => {
  const base = sanitizeLeafName(fileName);
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : '';
  let name = base;
  let n = 2;
  while (samples.get(samples.key(IMPORTED_KIT, name))) {
    name = `${stem}_${n}${ext}`;
    n += 1;
  }
  return name;
};

/**
 * Decode a File into the session cache.
 * @returns {Promise<{ kit: string, sample: string, buffer: AudioBuffer }>}
 */
export const loadAudioFileIntoCache = async (file) => {
  if (!isAudioFile(file)) {
    throw new Error(`Not an audio file: ${file?.name || 'unknown'}`);
  }
  await resume();
  const raw = await file.arrayBuffer();
  const buffer = await context.decodeAudioData(raw.slice(0));
  const sample = uniqueImportedName(file.name);
  samples.set(samples.key(IMPORTED_KIT, sample), buffer);
  return { kit: IMPORTED_KIT, sample, buffer };
};
