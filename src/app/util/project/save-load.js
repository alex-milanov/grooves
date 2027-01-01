import { dispatch } from 'iblokz-state';
import { closeXamplrImportDialog, loadProject, openXamplrImportDialog } from '../../state/project';
import { assignDrumRowSample, drumsRowCount } from '../../state/drums';
import { setRowCount } from '../../state/sequencer';
import {
  addLoopSlot,
  assignLoopSample,
  getLoopsTrack,
  loopBufferKey,
  loopsSlotCount,
  LOOPS_SLOT_MAX,
  slotHasContent,
} from '../../state/loops';
import { WORKSPACE_DRUMS, WORKSPACE_LOOPS } from '../../state/ui';
import { context, samples } from '../../services/audio';
import { installKitFromZip } from '../../services/library';
import { addKitToLibrary, LOOPS_SECTION, SAMPLES_SECTION } from '../library';
import { fitLibraryLoopToSlot } from '../loop-tempo';
import {
  attributionFromXamplrMeta,
  kitNameFromFilename,
  padsInOrder,
  uniqueKitName,
} from '../xamplr-kit';
import { serializeProject } from './document';
import { downloadBlob, pickFile, slugFilename } from './io';
import { packDawproject } from './dawproject';
import { midiBlob } from './midi';
import { packMultisample } from './multisample';
import { renderBounce } from '../../services/bounce';
import { bufferToWav } from '../buffer-to-wav';
import { bufferToAiff } from '../buffer-to-aiff';
import { bufferToOgg } from '../encode-ogg';
import { bounceFormat, clampBounceMeasures } from '../bounce-length';
import { projectBasename } from './name';
import { dumpProjectYaml } from './yaml';
import { loadProjectFile, missingDrumSamples, packProjectZip } from './zip';

/** Holds the opened xAmplR zip until the import-choice modal resolves. */
let pendingXamplr = null;

const slotsNeedingZip = (state) => {
  const slots = getLoopsTrack(state)?.loop?.slots ?? [];
  return slots.filter((slot) => slotHasContent(slot) && !(slot.kit && slot.sample));
};

/** Download session document only (`.grooves.yml`). Recorded loops without library provenance need ZIP. */
export const saveProjectYaml = async (state, opts) => {
  const stranded = slotsNeedingZip(state);
  if (stranded.length) {
    console.warn(
      'YAML save omits audio for recorded loop slots without a library sample; use ZIP for a portable project.',
      stranded.map((s) => s.id),
    );
  }
  const doc = serializeProject(state, { includeMedia: false });
  const text = dumpProjectYaml(doc);
  await downloadBlob(
    new Blob([text], { type: 'text/yaml;charset=utf-8' }),
    slugFilename(projectBasename(state), 'grooves.yml'),
    opts,
  );
};

/** Download portable archive (`.grooves.zip`) with project.yaml + attribution.md + media/. */
export const saveProjectZip = async (state, opts) => {
  const blob = await packProjectZip(state);
  await downloadBlob(blob, slugFilename(projectBasename(state), 'grooves.zip'), opts);
};

/** Download drum pattern as Standard MIDI (`.mid`) — one Type-1 drums track. */
export const saveProjectMidi = async (state, opts) => {
  await downloadBlob(midiBlob(state), slugFilename(projectBasename(state), 'mid'), opts);
};

/** Download session as DAWproject (`.dawproject`) — Scenes/ClipSlots for Bitwig. */
export const saveProjectDawproject = async (state, opts) => {
  const blob = await packDawproject(state);
  await downloadBlob(blob, slugFilename(projectBasename(state), 'dawproject'), opts);
};

/** Download drums kit as Bitwig/PreSonus `.multisample` (zones = row MIDI notes). */
export const saveProjectMultisample = async (state, opts) => {
  const blob = await packMultisample(state);
  await downloadBlob(blob, slugFilename(`${projectBasename(state)}-drums`, 'multisample'), opts);
};

/** Render drums + loops and download WAV, OGG, or AIFF. */
export const saveProjectBounce = async (state, opts) => {
  const dialog = state.ui?.saveDialog ?? {};
  const measures = clampBounceMeasures(dialog.measures, state);
  const format = bounceFormat(dialog.bounceFormat);
  const buffer = await renderBounce(state, measures);
  const blob =
    format.id === 'aiff'
      ? bufferToAiff(buffer)
      : format.id === 'ogg'
        ? await bufferToOgg(buffer)
        : bufferToWav(buffer);
  await downloadBlob(blob, slugFilename(projectBasename(state), format.ext), opts);
};

const installXamplrKit = async (file, zip, meta, section) => {
  let kits = null;
  dispatch((s) => {
    kits = s.library?.kits;
    return s;
  });
  const kitName = uniqueKitName(kits, kitNameFromFilename(file.name));
  const { list } = await installKitFromZip(zip, kitName);
  dispatch((s) => {
    const library = addKitToLibrary(s.library, kitName, list);
    return {
      ...s,
      library: section
        ? { ...library, path: ['library', section, kitName], selectedSample: null, focus: null }
        : library,
      attribution: {
        ...(s.attribution ?? {}),
        ...attributionFromXamplrMeta(meta, kitName),
      },
    };
  });
  return { kitName, list };
};

const assignKitToSequencer = (kitName, sampleNames) => {
  dispatch((s) => {
    let next = setRowCount(Math.max(drumsRowCount(s), sampleNames.length))(s);
    sampleNames.forEach((name, i) => {
      next = assignDrumRowSample(i, kitName, name)(next);
    });
    return {
      ...next,
      ui: { ...next.ui, activeWorkspace: WORKSPACE_DRUMS },
    };
  });
};

const assignKitToLoopSlots = (kitName, sampleNames) => {
  const count = Math.min(sampleNames.length, LOOPS_SLOT_MAX);
  if (sampleNames.length > LOOPS_SLOT_MAX) {
    console.warn(
      `xAmplR kit has ${sampleNames.length} samples; loop slots max is ${LOOPS_SLOT_MAX}. Extra samples stay in the kit.`,
    );
  }
  dispatch((s) => {
    let next = s;
    while (loopsSlotCount(next) < count) next = addLoopSlot(next);
    for (let i = 0; i < count; i += 1) {
      const name = sampleNames[i];
      const buffer = samples.get(samples.key(kitName, name));
      if (!buffer) {
        console.warn('xAmplR loop sample not loaded:', kitName, name);
        continue;
      }
      const fitted = fitLibraryLoopToSlot(context, buffer, next.transport);
      const key = loopBufferKey(i, 0);
      samples.set(key, fitted.buffer);
      next = assignLoopSample(i, {
        bufferKey: key,
        sourceBpm: fitted.sourceBpm,
        duration: fitted.duration,
        kit: kitName,
        sample: name,
      })(next);
    }
    return {
      ...next,
      ui: { ...next.ui, activeWorkspace: WORKSPACE_LOOPS },
    };
  });
};

export const cancelXamplrImport = () => {
  pendingXamplr = null;
  dispatch(closeXamplrImportDialog);
};

/** Install the pending xAmplR kit, then optionally map pads onto drums or loops. */
export const confirmXamplrImport = async (mode) => {
  const pending = pendingXamplr;
  pendingXamplr = null;
  dispatch(closeXamplrImportDialog);
  if (!pending) return null;

  const section = mode === 'loops' ? LOOPS_SECTION : mode === 'sequencer' ? SAMPLES_SECTION : null;
  const { kitName } = await installXamplrKit(pending.file, pending.zip, pending.meta, section);
  const sampleNames = padsInOrder(pending.meta);

  if (mode === 'sequencer') assignKitToSequencer(kitName, sampleNames);
  if (mode === 'loops') assignKitToLoopSlots(kitName, sampleNames);

  console.info(`xAmplR kit imported (${mode}):`, kitName, pending.file.name);
  return { kind: 'xamplr', kitName, mode };
};

/** File picker → Grooves project, or xAmplR kit zip with an import-choice modal. */
export const openProject = async () => {
  const file = await pickFile();
  if (!file) {
    console.info('Project load cancelled');
    return null;
  }
  try {
    const loaded = await loadProjectFile(file);
    if (loaded.kind === 'xamplr') {
      pendingXamplr = { file, zip: loaded.zip, meta: loaded.meta };
      dispatch(
        openXamplrImportDialog({
          fileName: file.name,
          sampleCount: padsInOrder(loaded.meta).length,
        }),
      );
      return { kind: 'xamplr-pending' };
    }

    pendingXamplr = null;
    dispatch(closeXamplrImportDialog);
    const { doc, kind, attribution } = loaded;
    const missing = missingDrumSamples(doc);
    if (missing.length) {
      console.warn('Project load: drum samples not in cache or zip', missing);
    }
    dispatch(loadProject(doc));
    dispatch((s) => ({ ...s, attribution: attribution ?? {} }));
    console.info(`Project loaded (${kind}):`, doc.name || file.name);
    return { doc, kind };
  } catch (err) {
    console.error('Project load failed:', file.name, err);
    throw err;
  }
};
