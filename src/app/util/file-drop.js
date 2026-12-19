/** HTML5 file-drop handlers. Hover highlight is a CSS class on the target. */

import { audioFilesFromList, dataTransferHasFiles } from './import-audio';

/** Last drop-target key under the drag (`drum-row-0`, …). Read by the view for `.drop-hover`. */
let hoverKey = null;

export const isDropHover = (key) => hoverKey === key;

const allowCopy = (ev) => {
  ev.preventDefault();
  ev.stopPropagation();
  if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
};

const clearHover = () => {
  hoverKey = null;
};

/**
 * Snabbdom `on` handlers for a drop target.
 * @param {string} key
 * @param {(files: File[]) => void} onFiles
 */
export const fileDropOn = (key, onFiles) => ({
  dragenter: (ev) => {
    if (!dataTransferHasFiles(ev.dataTransfer)) return;
    allowCopy(ev);
    hoverKey = key;
  },
  dragover: (ev) => {
    if (!dataTransferHasFiles(ev.dataTransfer)) return;
    allowCopy(ev);
    hoverKey = key;
  },
  dragleave: (ev) => {
    const el = ev.currentTarget;
    if (ev.relatedTarget && el.contains(ev.relatedTarget)) return;
    if (hoverKey === key) hoverKey = null;
  },
  drop: (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    clearHover();
    const files = audioFilesFromList(ev.dataTransfer?.files);
    if (files.length) onFiles(files);
    else if (ev.dataTransfer?.files?.length) {
      console.warn('drop: ignored non-audio file(s)');
    }
  },
});

let onStop = () => {};

/** Stop the browser from navigating away when a file misses a slot. */
export const startFileDropGuard = () => {
  stopFileDropGuard();
  const onDragOver = (ev) => {
    if (!dataTransferHasFiles(ev.dataTransfer)) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (ev) => {
    if (!dataTransferHasFiles(ev.dataTransfer)) return;
    ev.preventDefault();
    clearHover();
  };
  const onDragEnd = () => clearHover();
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('drop', onDrop);
  window.addEventListener('dragend', onDragEnd);
  onStop = () => {
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('drop', onDrop);
    window.removeEventListener('dragend', onDragEnd);
  };
};

export const stopFileDropGuard = () => onStop();
