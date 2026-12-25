import JSZip from 'jszip';
import { dispatch } from 'iblokz-state';
import { context, samples } from './audio';
import {
  defaultAssignments,
  filesFromMetadata,
  samplesFromMetadata,
  SAMPLES_SECTION,
  LOOPS_SECTION,
} from '../util/library';
import { findKitSampleFile, findMetadataFile, parseXamplrMetadata } from '../util/xamplr-kit';
import { createDrumRow, mapDrumsTrack, rowSample } from '../state/drums';

const DRUMS_KIT_URL = 'assets/kits/basic-drum-kit.zip';
const DRUMS_KIT_NAME = 'basic_drum_kit';
const LOOPS_KIT_URL = 'assets/loops/basic-loops.zip';
const LOOPS_KIT_NAME = 'basic_loops';

const loadKitBuffers = async (zip, meta, kitName, metadataPath) => {
  const entries = Object.entries(filesFromMetadata(meta));
  let loaded = 0;
  await Promise.all(
    entries.map(async ([name, file]) => {
      const entry = findKitSampleFile(zip, file, metadataPath);
      if (!entry) {
        console.warn('kit zip: missing sample', file);
        return;
      }
      const buf = await entry.async('arraybuffer');
      const buffer = await context.decodeAudioData(buf.slice(0));
      samples.set(samples.key(kitName, name), buffer);
      loaded += 1;
    }),
  );
  if (!loaded) throw new Error('Kit zip has no loadable samples');
};

/** Decode an xAmplR pad-kit zip into the sample cache under `kitName`. */
export const installKitFromZip = async (zip, kitName) => {
  const metaFile = findMetadataFile(zip);
  if (!metaFile) throw new Error('Invalid xAmplR kit: missing metadata.json');
  const meta = parseXamplrMetadata(await metaFile.async('string'));
  await loadKitBuffers(zip, meta, kitName, metaFile.name);
  return { kitName, meta, list: samplesFromMetadata(meta) };
};

const loadZipKit = async (url, kitName) => {
  const res = await fetch(url);
  const buf = await res.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  return installKitFromZip(zip, kitName);
};

let onStop = () => {};
export const stop = () => onStop();

export const start = ({ state$ }) => {
  Promise.all([
    loadZipKit(DRUMS_KIT_URL, DRUMS_KIT_NAME).catch((err) => {
      console.warn('drums kit load failed:', err);
      return null;
    }),
    loadZipKit(LOOPS_KIT_URL, LOOPS_KIT_NAME).catch((err) => {
      console.warn('loops kit load failed:', err);
      return null;
    }),
  ]).then(([drums, loops]) => {
    dispatch((s) => {
      const samplesTree = { ...(s.library?.kits?.[SAMPLES_SECTION] ?? {}) };
      const loopsTree = { ...(s.library?.kits?.[LOOPS_SECTION] ?? {}) };
      let next = s;

      if (drums) {
        samplesTree[drums.kitName] = drums.list;
        next = mapDrumsTrack(next, (track) => {
          const assignments = defaultAssignments(drums.meta, drums.kitName);
          const rows = track.rows?.length
            ? track.rows.map((row, i) => {
                if (rowSample(row)) return row;
                const a = assignments[i];
                return a ? { ...row, sample: { kit: a.kit, file: a.sample } } : row;
              })
            : [0, 1, 2, 3].map((i) => {
                const a = assignments[i];
                return createDrumRow(i, a ? { kit: a.kit, file: a.sample } : null);
              });
          return { ...track, rows };
        });
      }
      if (loops) {
        loopsTree[loops.kitName] = loops.list;
      }

      return {
        ...next,
        library: {
          ...next.library,
          path: next.library?.path?.length ? next.library.path : ['library', SAMPLES_SECTION],
          kits: {
            [SAMPLES_SECTION]: samplesTree,
            [LOOPS_SECTION]: loopsTree,
          },
        },
      };
    });
  });

  onStop = () => {};
};

export default {
  start,
  stop,
};
