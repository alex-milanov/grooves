import { quantizeTargetSeconds, trimPadBuffer } from './loop-quantize';
import { barSeconds } from './transport-clock';

/** Assumed BPM for library loops and legacy slots without sourceBpm. */
export const DEFAULT_LOOP_SOURCE_BPM = 120;

export const loopPlaybackRate = (sourceBpm, transport) => {
  const current = transport?.bpm ?? DEFAULT_LOOP_SOURCE_BPM;
  const source = sourceBpm ?? DEFAULT_LOOP_SOURCE_BPM;
  if (!source) return 1;
  return current / source;
};

/** Audible loop length after tempo stretch (source buffer unchanged). */
export const loopPlaybackDuration = (sourceDuration, sourceBpm, transport) => {
  if (!sourceDuration) return 0;
  const rate = loopPlaybackRate(sourceBpm, transport);
  if (!rate) return sourceDuration;
  return sourceDuration / rate;
};

/**
 * Fit a library sample into a slot: quantize to whole bars at the loop's
 * source BPM, then derive session duration via tempo stretch. Do not trim to
 * the session bar first — that pads silence (e.g. half a bar at 60 vs a 120
 * loop) and double-applies stretch when sourceBpm stays at 120.
 */
export const fitLibraryLoopToSlot = (
  audioCtx,
  buffer,
  transport,
  sourceBpm = DEFAULT_LOOP_SOURCE_BPM,
) => {
  const bpm = sourceBpm ?? DEFAULT_LOOP_SOURCE_BPM;
  const sourceBar = barSeconds({ ...(transport ?? {}), bpm });
  const trimmed = trimPadBuffer(
    audioCtx,
    buffer,
    quantizeTargetSeconds(buffer.duration, sourceBar),
  );
  return {
    buffer: trimmed,
    sourceBpm: bpm,
    duration: loopPlaybackDuration(trimmed.duration, bpm, transport),
  };
};

/**
 * Fit a dropped/imported file: quantize to whole bars at the *session* BPM
 * (same idea as a recorded take). Library loops keep the 120 BPM assumption.
 */
export const fitImportedLoopToSlot = (audioCtx, buffer, transport) => {
  const bpm = transport?.bpm ?? DEFAULT_LOOP_SOURCE_BPM;
  return fitLibraryLoopToSlot(audioCtx, buffer, transport, bpm);
};

export const slotSourceBpm = (slot, layerIndex = 0) =>
  slot?.sourceBpms?.[layerIndex] ?? slot?.sourceBpm ?? DEFAULT_LOOP_SOURCE_BPM;

export const slotPlaybackFromBuffer = (buffer, slot, transport, layerIndex = 0) => {
  if (!buffer) return { rate: 1, duration: slot?.duration ?? 0 };
  const sourceBpm = slotSourceBpm(slot, layerIndex);
  const rate = loopPlaybackRate(sourceBpm, transport);
  const duration = loopPlaybackDuration(buffer.duration, sourceBpm, transport);
  return { rate, duration, sourceBpm, sourceDuration: buffer.duration };
};

export const slotPlaybackPatch = (slot, transport, buffer) => {
  if (!buffer || !slot?.bufferKeys?.length) return null;
  const { duration } = slotPlaybackFromBuffer(buffer, slot, transport);
  if (duration === slot.duration) return null;
  return { duration };
};
