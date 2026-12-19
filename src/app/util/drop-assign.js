/** Decode a dropped audio file and assign it like a library sample. */

import { dispatch } from 'iblokz-state';
import { context, samples } from '../services/audio';
import { drumsRowCount } from '../state/drums';
import { assignRowSample, clearDeleteArmedRow, selectRow, setRowCount } from '../state/sequencer';
import {
  addLoopSlot,
  assignLoopSample,
  clearDeleteArmedSlot,
  LOOPS_SLOT_MAX,
  loopBufferKey,
  loopsSlotCount,
  selectLoopSlot,
} from '../state/loops';
import { ensureImportedInLibrary, LOOPS_SECTION, SAMPLES_SECTION } from './library';
import { fitImportedLoopToSlot } from './loop-tempo';
import { isAudioFile, loadAudioFileIntoCache } from './import-audio';

const firstAudioFile = (files) => (files ?? []).find(isAudioFile) ?? null;

/** Drop onto a sequencer row, or the ghost “+” to add a row and assign. */
export const dropFilesOnDrumRow = async (rowIndex, files, { ghost = false } = {}) => {
  const file = firstAudioFile(files);
  if (!file) return;
  try {
    const { kit, sample } = await loadAudioFileIntoCache(file);
    dispatch((s) => {
      let next = clearDeleteArmedRow(s);
      const row = ghost ? drumsRowCount(next) : rowIndex;
      if (ghost) next = setRowCount(row + 1)(next);
      next = assignRowSample(row, kit, sample)(next);
      next = {
        ...next,
        library: ensureImportedInLibrary(next.library, SAMPLES_SECTION, sample),
      };
      return selectRow(row)(next);
    });
  } catch (err) {
    console.warn('drop: drum assign failed', err);
  }
};

/** Drop onto a loop slot, or the ghost “+” to add a slot and assign. */
export const dropFilesOnLoopSlot = async (slotIndex, files, { ghost = false } = {}) => {
  const file = firstAudioFile(files);
  if (!file) return;
  try {
    const { kit, sample, buffer } = await loadAudioFileIntoCache(file);
    dispatch((s) => {
      let next = clearDeleteArmedSlot(s);
      let index = slotIndex;
      if (ghost) {
        if (loopsSlotCount(next) >= LOOPS_SLOT_MAX) return next;
        next = addLoopSlot(next);
        index = loopsSlotCount(next) - 1;
      }
      if (index < 0 || index >= loopsSlotCount(next)) return next;
      const fitted = fitImportedLoopToSlot(context, buffer, next.transport);
      const key = loopBufferKey(index, 0);
      samples.set(key, fitted.buffer);
      next = assignLoopSample(index, {
        bufferKey: key,
        sourceBpm: fitted.sourceBpm,
        duration: fitted.duration,
        kit,
        sample,
      })(next);
      next = selectLoopSlot(index)(next);
      return {
        ...next,
        library: ensureImportedInLibrary(next.library, LOOPS_SECTION, sample),
      };
    });
  } catch (err) {
    console.warn('drop: loop assign failed', err);
  }
};
