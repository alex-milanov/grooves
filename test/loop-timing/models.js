'use strict';

/**
 * Pure timing models: js-loop-station vs grooves.
 * Injected clocks — measure trigger→capture lag and multi-cycle phase lock.
 */

const mod = (n, m) => ((n % m) + m) % m;

const phaseAt = (startedAt, duration, atTime) => {
  if (startedAt == null || !duration) return 0;
  return mod(atTime - startedAt, duration) / duration;
};

const phaseDelta = (a, b) => {
  const d = Math.abs(a - b);
  return Math.min(d, 1 - d);
};

const ms = (seconds) => Math.round(seconds * 1e6) / 1e3;

/**
 * js-loop-station
 * - origin = triggerAt (press)
 * - no leadPad / latency skip
 * - after decode: start(triggeredAt) in the past → audible now from offset 0
 * - on play restart: startedAt rewritten to playArmAt
 */
const jlsRecord = ({
  triggerAt,
  captureDelay = 0,
  recordSeconds,
  decodeDelay = 0,
  quantizeDuration,
}) => {
  const captureAt = triggerAt + Math.max(0, captureDelay);
  const stopAt = captureAt + recordSeconds;
  const playArmAt = stopAt + Math.max(0, decodeDelay);
  const rawDuration = recordSeconds;
  const duration = quantizeDuration ? quantizeDuration(rawDuration) : rawDuration;

  return {
    model: 'js-loop-station',
    triggerAt,
    captureAt,
    stopAt,
    playArmAt,
    startLag: captureAt - triggerAt,
    leadPad: 0,
    preRoll: 0,
    latencySkip: 0,
    /** Musical origin used while recording */
    pressOrigin: triggerAt,
    /** Clock used for UI/phase after play arm */
    startedAt: playArmAt,
    duration,
    /** Wall time of first buffer sample's audio */
    firstSampleWall: captureAt,
    /** How late first sample is vs the press (uncompensated) */
    alignVsPressMs: ms(captureAt - triggerAt),
    /** Playback starts from buffer head at playArmAt (past start() ignored) */
    playOffset: 0,
    phaseJoin: false,
  };
};

/**
 * grooves
 * - origin scheduled from trigger (caller supplies prevBar / nextBar / trigger)
 * - leadPad absorbs startLag (+ early-punch head)
 * - preRoll trims count-in head
 * - startedAt stays origin; play phase-joins at playArmAt
 */
const groovesRecord = ({
  triggerAt,
  origin,
  captureDelay = 0,
  recordSeconds,
  decodeDelay = 0,
  latencySkip = 0,
  quantizeDuration,
}) => {
  const captureAt = triggerAt + Math.max(0, captureDelay);
  const stopAt = captureAt + recordSeconds;
  const playArmAt = stopAt + Math.max(0, decodeDelay);
  const startLag = Math.max(0, captureAt - triggerAt);

  let leadPad = 0;
  let preRoll = 0;
  if (origin > triggerAt + 0.001) {
    preRoll = Math.max(0, origin - captureAt);
  } else if (triggerAt > origin + 0.001) {
    leadPad = triggerAt - origin + startLag;
  } else {
    leadPad = startLag;
  }
  if (preRoll > 0) leadPad = 0;

  const measured = Math.max(0, recordSeconds - latencySkip - preRoll) + leadPad;
  const duration = quantizeDuration ? quantizeDuration(measured) : measured;

  // After trimPad: silence [0, leadPad), then audio from captureAt+latencySkip+preRoll.
  // That slice is placed at buffer time leadPad → plays at wall origin+leadPad when phase-joined.
  const trimmedFromWall = captureAt + latencySkip + preRoll;
  const placedAt = origin + leadPad;

  return {
    model: 'grooves',
    triggerAt,
    captureAt,
    stopAt,
    playArmAt,
    startLag,
    leadPad,
    preRoll,
    latencySkip,
    pressOrigin: origin,
    startedAt: origin,
    duration,
    trimmedFromWall,
    placedAt,
    /** How far the *played* slot (origin+leadPad) sits after the press */
    alignVsPressMs: ms(placedAt - triggerAt),
    /**
     * placedAt − trimmedFromWall.
     * 0 ⇒ pad alone matched capture; −latencySkip ⇒ monitor skip pulled content earlier (by design).
     */
    padResidualMs: ms(placedAt - trimmedFromWall),
    playOffset: null,
    phaseJoin: true,
  };
};

/**
 * Sample UI phase vs buffer phase over N cycles.
 * grooves: buffer offset at arm = phaseAt(startedAt, duration, playArmAt) * duration
 * jls: buffer offset at arm = 0, startedAt = playArmAt
 */
const sampleCyclePhases = (take, cycles = 8) => {
  const { startedAt, duration, playArmAt, phaseJoin } = take;
  const armOffset = phaseJoin ? phaseAt(startedAt, duration, playArmAt) * duration : 0;
  // Effective audio timeline origin: when buffer sample 0 would have played
  const bufferOrigin = playArmAt - armOffset;

  const rows = [];
  for (let n = 1; n <= cycles; n++) {
    const atTime = playArmAt + n * duration;
    const uiPhase = phaseAt(startedAt, duration, atTime);
    const bufferPhase = phaseAt(bufferOrigin, duration, atTime);
    rows.push({
      cycle: n,
      atTime,
      uiPhase,
      bufferPhase,
      uiVsBuffer: phaseDelta(uiPhase, bufferPhase),
      uiVsBufferMs: ms(phaseDelta(uiPhase, bufferPhase) * duration),
    });
  }
  return rows;
};

const maxUiVsBufferMs = (rows) => rows.reduce((m, r) => Math.max(m, r.uiVsBufferMs), 0);

const barQuantize = (barSeconds) => (raw) => {
  if (!barSeconds || raw <= 0) return Math.max(raw, 0.001);
  const edge = 0.125;
  if (raw < barSeconds) return barSeconds;
  const full = Math.floor(raw / barSeconds);
  const frac = (raw - full * barSeconds) / barSeconds;
  const bars = frac < edge ? Math.max(1, full) : full + 1;
  return bars * barSeconds;
};

/** Duration mismatch: engine loops buffer.duration but UI uses a different period. */
const withDurationMismatch = (take, uiDuration) => ({
  ...take,
  duration: uiDuration,
  bufferDuration: take.duration,
});

/**
 * When UI duration ≠ buffer loop period, phase error grows across cycles.
 * Models the “drifts as the cycle progresses” feel.
 */
const sampleMismatchedPhases = (take, cycles = 8) => {
  const bufferDuration = take.bufferDuration ?? take.duration;
  const uiDuration = take.duration;
  const { startedAt, playArmAt, phaseJoin } = take;
  const armOffset = phaseJoin ? phaseAt(startedAt, uiDuration, playArmAt) * uiDuration : 0;
  const bufferOrigin = playArmAt - armOffset;

  const rows = [];
  for (let n = 1; n <= cycles; n++) {
    const atTime = playArmAt + n * uiDuration;
    const uiPhase = phaseAt(startedAt, uiDuration, atTime);
    const bufferPhase = phaseAt(bufferOrigin, bufferDuration, atTime);
    rows.push({
      cycle: n,
      uiPhase,
      bufferPhase,
      uiVsBuffer: phaseDelta(uiPhase, bufferPhase),
      uiVsBufferMs: ms(phaseDelta(uiPhase, bufferPhase) * Math.min(uiDuration, bufferDuration)),
    });
  }
  return rows;
};

module.exports = {
  phaseAt,
  phaseDelta,
  ms,
  jlsRecord,
  groovesRecord,
  sampleCyclePhases,
  sampleMismatchedPhases,
  maxUiVsBufferMs,
  barQuantize,
  withDurationMismatch,
};
