/** Build and parse ZIP `attribution.md` credits for packed project WAVs. */

import { FREESOUND_KIT, freesoundPageUrl } from '../freesound';
import { IMPORTED_KIT, LOOPS_SECTION, SAMPLES_SECTION } from '../library';
import { parseLoopMediaPath, parseSampleMediaPath } from './paths';

const CC0 = 'CC0 1.0';
const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

const factoryCredit = (title, author, id) => ({
  source: 'Freesound',
  title,
  author,
  url: `https://freesound.org/s/${id}/`,
  license: CC0,
  licenseUrl: CC0_URL,
});

/** Bundled drum kit credits from References.md (CC0, verified December 2026). */
const FACTORY_DRUMS = {
  'PD-KICK-03.wav': factoryCredit('PD-KICK-03.wav', 'AKUSTIKA', 494407),
  'PD-KICK-04.wav': factoryCredit('PD-KICK-04.wav', 'AKUSTIKA', 494406),
  'Rpeople_Snare3.wav': factoryCredit('Rpeople_Snare3.wav', 'rhythmpeople', 165207),
  'Snare 20.wav': factoryCredit('Snare 20.wav', 'johnthewizar', 264795),
  'HCR-01.wav': factoryCredit('HCR-01.wav', 'AKUSTIKA', 422304),
  'Percussion clave like hit': factoryCredit('Percussion clave like hit', 'Sajmund', 132417),
  'floor tom.wav': factoryCredit('floor tom.wav', 'Logicogonist', 209877),
  'mid tom.wav': factoryCredit('mid tom.wav', 'Logicogonist', 209879),
  'hi tom.wav': factoryCredit('hi tom.wav', 'Logicogonist', 209876),
};

/** Bundled loop kit credits from References.md (CC0, verified December 2026). */
const FACTORY_LOOPS = {
  'Drum and Kalimba Organic Loop with Noise Background at 120bpm': factoryCredit(
    'Drum and Kalimba Organic Loop with Noise Background at 120bpm',
    'bassimat',
    843466,
  ),
  'funky breakbeat loop - 1 bar - 120 bpm': factoryCredit(
    'funky breakbeat loop - 1 bar - 120 bpm',
    'Liquid_Tribal',
    585466,
  ),
  'Drumloop - Classic breakbeat (Amen Break at 120 BPM)': factoryCredit(
    'Drumloop - Classic breakbeat (Amen Break at 120 BPM)',
    'Bronxio',
    200174,
  ),
  'ChunkyChonker_120BPM.wav': factoryCredit('ChunkyChonker_120BPM.wav', 'synxwtf', 615755),
  'Tambourine_Loop_120bpm.wav': factoryCredit(
    'Tambourine_Loop_120bpm.wav',
    'radiopassiveboy',
    219255,
  ),
  'son.wav': factoryCredit('son.wav', 'njdunn', 148105),
};

export const sampleAttributionKey = (kit, file) => `${kit}/${file}`;

/** Credit stored when a FreeSound hit is assigned into the session. */
export const freesoundAttribution = (sample) => ({
  source: 'Freesound',
  title: sample?.name || '',
  author: sample?.author || '',
  url: freesoundPageUrl(sample),
  license: sample?.license || 'unknown',
  id: sample?.id ?? null,
});

export const withSampleAttribution = (attribution, kit, file, credit) => ({
  ...(attribution ?? {}),
  [sampleAttributionKey(kit, file)]: credit,
});

const remembered = (state, kit, file) =>
  state.attribution?.[sampleAttributionKey(kit, file)] ?? null;

const inferFreesound = (file) => {
  const id = String(file ?? '').match(/^(\d+)-/)?.[1];
  if (!id) return null;
  return {
    source: 'Freesound',
    title: file,
    url: `https://freesound.org/s/${id}/`,
    license: 'unknown',
  };
};

const resolveSampleCredit = (state, kit, file, section) => {
  const stored = remembered(state, kit, file);
  if (stored) return { ...stored, section, kit, file };

  if (kit === 'basic_drum_kit' && FACTORY_DRUMS[file]) {
    return { ...FACTORY_DRUMS[file], section, kit, file };
  }
  if (kit === 'basic_loops' && FACTORY_LOOPS[file]) {
    return { ...FACTORY_LOOPS[file], section, kit, file };
  }
  if (kit === FREESOUND_KIT) {
    const inferred = inferFreesound(file) ?? {
      source: 'Freesound',
      title: file,
      license: 'unknown',
    };
    return { ...inferred, section, kit, file };
  }
  if (kit === IMPORTED_KIT) {
    return { source: 'Imported file', title: file, license: 'unknown', section, kit, file };
  }
  return { source: `Library kit ${kit}`, title: file, license: 'unknown', section, kit, file };
};

const findLoopSlot = (state, slotId) => {
  const loops = (state.tracks ?? []).find((t) => t.id === 'trk-loops' || t.type === 'loop');
  const slots = loops?.loop?.slots ?? [];
  const index = slots.findIndex((slot, i) => (slot.id || `slot-${i}`) === slotId);
  return index >= 0 ? { slot: slots[index], index } : null;
};

const resolvePathCredit = (state, path) => {
  const sample = parseSampleMediaPath(path);
  if (sample) return resolveSampleCredit(state, sample.kit, sample.file, SAMPLES_SECTION);

  const loop = parseLoopMediaPath(path);
  if (!loop) return { source: 'unknown', title: path, license: 'unknown' };

  const found = findLoopSlot(state, loop.slotId);
  const slot = found?.slot;
  if (loop.layer === 0 && slot?.kit && slot?.sample) {
    return resolveSampleCredit(state, slot.kit, slot.sample, LOOPS_SECTION);
  }

  const stored = state.attribution?.[path];
  if (stored) return stored;

  return {
    source: loop.layer > 0 ? 'Recorded overdub in Grooves' : 'Recorded in Grooves',
    title: path,
    license: 'unknown',
  };
};

const creditLines = (credit) =>
  [
    credit.section && credit.kit && credit.file
      ? `- Library: ${credit.section} / ${credit.kit} / ${credit.file}`
      : null,
    credit.source ? `- Source: ${credit.source}` : null,
    credit.title ? `- Title: ${credit.title}` : null,
    credit.author ? `- Author: ${credit.author}` : null,
    credit.url ? `- URL: ${credit.url}` : null,
    credit.license ? `- License: ${credit.license}` : null,
    credit.licenseUrl ? `- License URL: ${credit.licenseUrl}` : null,
  ].filter(Boolean);

/**
 * Markdown credits for the WAV paths actually written into the ZIP.
 * @param {object} state
 * @param {string[]} packedPaths
 */
export const buildAttributionMarkdown = (state, packedPaths) => {
  const paths = [...(packedPaths ?? [])].sort();
  const body = paths
    .map((path) =>
      [`## ${path}`, '', ...creditLines(resolvePathCredit(state, path)), ''].join('\n'),
    )
    .join('\n');

  return ['# Attribution', '', 'Audio sources used in this Grooves project.', '', body].join('\n');
};

const parseLibrary = (value) => {
  const m = String(value ?? '').match(/^(samples|loops) \/ ([^/]+) \/ (.+)$/);
  if (!m) return null;
  return { section: m[1], kit: m[2], file: m[3] };
};

/**
 * Parse attribution.md written by `buildAttributionMarkdown`.
 * Keys are `{kit}/{file}` for library samples, and the ZIP path for recorded loop layers.
 * @param {string} text
 */
export const parseAttributionMarkdown = (text) => {
  const attribution = {};
  const blocks = String(text ?? '')
    .split(/^## /m)
    .slice(1);

  blocks.forEach((block) => {
    const lines = block.split('\n');
    const path = lines[0].trim();
    if (!path) return;

    const credit = {};
    lines.slice(1).forEach((line) => {
      const m = line.match(/^- ([^:]+): (.+)$/);
      if (!m) return;
      const key = m[1].trim().toLowerCase();
      const value = m[2].trim();
      if (key === 'library') Object.assign(credit, parseLibrary(value) ?? {});
      if (key === 'source') credit.source = value;
      if (key === 'title') credit.title = value;
      if (key === 'author') credit.author = value;
      if (key === 'url') credit.url = value;
      if (key === 'license') credit.license = value;
      if (key === 'license url') credit.licenseUrl = value;
    });

    if (credit.kit && credit.file) {
      attribution[sampleAttributionKey(credit.kit, credit.file)] = credit;
    } else {
      attribution[path] = credit;
    }
  });

  return attribution;
};
