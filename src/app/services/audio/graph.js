import { Subject } from 'rxjs';
import { context, vcf as createVcf } from 'iblokz-audio';
import { resolveEdgeGain } from '../../util/routing';
import { getRowParams } from '../../state/drums';
import { getSlotParams } from '../../state/loops';
import { RECORD_LATENCY_PAD_DEFAULT } from '../../state/audio';
import { applyReverbBus, createReverbBus } from './reverb';

export { context };

export const sampleTriggered$ = new Subject();

const scheduled = [];
const nodeRegistry = new Map();
const edgeGains = new Map();
let wired = false;

const restoreGraph = (data) => {
  if (!data?.nodeRegistry) return;
  data.nodeRegistry.forEach((entry, id) => nodeRegistry.set(id, entry));
  data.edgeGains?.forEach((gain, id) => edgeGains.set(id, gain));
  wired = !!data.wired;
};

if (typeof module !== 'undefined' && module.hot?.data) restoreGraph(module.hot.data);

const removeScheduled = (entry) => {
  const i = scheduled.indexOf(entry);
  if (i !== -1) scheduled.splice(i, 1);
};

const createDelayBus = ({ time = 0.375, feedback = 0.35 } = {}) => {
  const input = context.createGain();
  const output = context.createGain();
  const delay = context.createDelay(Math.max(time * 2, 1));
  const feedbackGain = context.createGain();
  delay.delayTime.value = time;
  feedbackGain.gain.value = feedback;
  input.connect(delay);
  delay.connect(output);
  delay.connect(feedbackGain);
  feedbackGain.connect(delay);
  return { input, output, delay, feedbackGain };
};

const ensureNode = (def, mixer) => {
  if (nodeRegistry.has(def.id)) return nodeRegistry.get(def.id);

  let entry;
  switch (def.kind) {
    case 'row-in':
    case 'track-in': {
      const gain = context.createGain();
      gain.gain.value = 1;
      entry = { def, input: gain, output: gain };
      break;
    }
    case 'insert': {
      const filter = createVcf({ type: 'lowpass', cutoff: 1, resonance: 0 });
      entry = { def, iblokz: filter, input: filter.through, output: filter.through };
      break;
    }
    case 'fader': {
      const gain = context.createGain();
      gain.gain.value = 0.85;
      const panner = context.createStereoPanner();
      panner.pan.value = 0;
      gain.connect(panner);
      entry = { def, input: gain, output: panner, panner, row: def.row };
      break;
    }
    case 'part-fader': {
      const gain = context.createGain();
      gain.gain.value = 1;
      entry = { def, input: gain, output: gain };
      break;
    }
    case 'bus': {
      if (def.bus === 'reverb') {
        const reverb = createReverbBus(mixer?.buses?.reverb ?? {});
        entry = { def, reverb, input: reverb.input, output: reverb.output };
      } else {
        const buses = mixer?.buses?.delay ?? {};
        const delay = createDelayBus(buses);
        entry = { def, ...delay };
      }
      break;
    }
    case 'master': {
      const gain = context.createGain();
      gain.gain.value = 1;
      entry = { def, input: gain, output: gain };
      break;
    }
    case 'destination':
      entry = { def, input: context.destination, output: null };
      break;
    default:
      entry = { def, input: null, output: null };
  }

  nodeRegistry.set(def.id, entry);
  return entry;
};

export const ensureNodes = (routing, mixer) => {
  routing.nodes.forEach((def) => ensureNode(def, mixer));
};

const getEdgeGain = (edgeId) => {
  if (!edgeGains.has(edgeId)) {
    edgeGains.set(edgeId, context.createGain());
  }
  return edgeGains.get(edgeId);
};

const wireEdges = (routing) => {
  routing.edges.forEach((edge) => {
    if (edge.enabled === false) return;
    const from = nodeRegistry.get(edge.from);
    const to = nodeRegistry.get(edge.to);
    if (!from?.output || !to?.input) return;
    const gain = getEdgeGain(edge.id);
    try {
      from.output.connect(gain);
      gain.connect(to.input);
    } catch (_) {
      /* already connected */
    }
  });
  wired = true;
};

const setGain = (param, value) => {
  // AudioParam stores float32, so 0.85 reads back as 0.8500000238418579.
  if (!param || param.value === Math.fround(value)) return;
  param.value = value;
};

/** Map stored 0–1 pan (0.5 center) onto StereoPanner's −1…1. */
const panToStereo = (pan) => {
  const n = Number(pan);
  const ui = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5;
  return ui * 2 - 1;
};

const updateEdgeGains = (routing, rowParams, drumsChannel, loopSlots) => {
  routing.edges.forEach((edge) => {
    const gain = getEdgeGain(edge.id);
    const enabled = edge.enabled !== false;
    setGain(gain.gain, enabled ? resolveEdgeGain(edge, rowParams, drumsChannel, loopSlots) : 0);
  });
};

const syncMasterVolume = (mixer) => {
  const master = nodeRegistry.get('master');
  if (master?.output) setGain(master.output.gain, mixer?.master?.volume ?? 1);
};

/** Same 0–1 → Hz curve as iblokz-audio, kept local so live writes can skip unchanged filters. */
const cutoffToFreq = (cutoff) => {
  const minValue = 40;
  const maxValue = context.sampleRate / 2;
  const octaves = Math.log(maxValue / minValue) / Math.LN2;
  return maxValue * 2 ** (octaves * (cutoff - 1));
};

/**
 * Write a row/slot filter only when cutoff or resonance actually changed.
 * A volume move used to reschedule every filter, and those writes stalled phone playback.
 */
const syncVcf = (vcfNode, vcf) => {
  const node = vcfNode?.iblokz;
  const filter = node?.through;
  if (!filter) return;

  const cutoff = vcf?.cutoff ?? 1;
  const resonance = vcf?.resonance ?? 0;
  const prefs = node.prefs ?? {};
  if (filter.type !== 'lowpass') filter.type = 'lowpass';

  if (prefs.cutoff !== cutoff) {
    const now = context.currentTime;
    filter.frequency.cancelScheduledValues(now);
    filter.frequency.setValueAtTime(cutoffToFreq(cutoff), now);
  }
  if (prefs.resonance !== resonance) {
    const now = context.currentTime;
    filter.Q.cancelScheduledValues(now);
    filter.Q.setValueAtTime(resonance * 30, now);
  }
  if (prefs.cutoff !== cutoff || prefs.resonance !== resonance || prefs.type !== 'lowpass') {
    node.prefs = { ...prefs, type: 'lowpass', cutoff, resonance };
  }
};

const syncBusParams = (mixer) => {
  const rev = nodeRegistry.get('bus-reverb');
  if (rev?.reverb) applyReverbBus(rev.reverb, mixer?.buses?.reverb ?? {});
  const dly = nodeRegistry.get('bus-delay');
  if (dly?.delay) {
    const b = mixer?.buses?.delay ?? {};
    setGain(dly.delay.delayTime, b.time ?? 0.375);
    setGain(dly.feedbackGain.gain, b.feedback ?? 0.35);
  }
};

export const syncRowMixer = (rowParams, rows) => {
  for (let row = 0; row < rows; row++) {
    const params = getRowParams(rowParams, row);
    const fader = nodeRegistry.get(`row-${row}-fader`) ?? nodeRegistry.get(`track-${row}-fader`);
    if (fader?.input) {
      setGain(fader.input.gain, params.muted ? 0 : params.volume);
    }
    if (fader?.panner) {
      setGain(fader.panner.pan, panToStereo(params.pan));
    }
    const vcfNode = nodeRegistry.get(`row-${row}-vcf`) ?? nodeRegistry.get(`track-${row}-vcf`);
    syncVcf(vcfNode, params.vcf);
  }
};

export const syncLoopSlotMixer = (slots) => {
  if (!slots?.length) return;
  for (let slot = 0; slot < slots.length; slot++) {
    const params = getSlotParams(slots[slot]);
    const fader = nodeRegistry.get(`loop-${slot}-fader`);
    if (fader?.input) {
      setGain(fader.input.gain, params.muted ? 0 : params.volume);
    }
    if (fader?.panner) {
      setGain(fader.panner.pan, panToStereo(params.pan));
    }
    const vcfNode = nodeRegistry.get(`loop-${slot}-vcf`);
    syncVcf(vcfNode, params.vcf);
  }
};

const rowCountFromRouting = (routing) =>
  (routing?.nodes ?? []).filter((n) => n.kind === 'fader' && (n.row != null || n.track != null))
    .length;

/**
 * Live mixer/FX values on already-wired nodes — no reconnect.
 * Jam-station updates prefs only when instrument state changed; each write
 * below also leaves a node alone when that node's value is already current.
 */
export const syncMixerParams = (routing, rowParams, mixer, drumsChannel, loopsTrack = null) => {
  const loopSlots = loopsTrack?.loop?.slots;
  updateEdgeGains(routing, rowParams, drumsChannel, loopSlots);
  syncRowMixer(rowParams, rowCountFromRouting(routing));
  syncLoopSlotMixer(loopSlots);
  syncMasterVolume(mixer);
  syncBusParams(mixer);
  syncPartLoopsMixer(loopsTrack?.channel);
};

export const applyRouting = (
  routing,
  rowParams,
  mixer,
  drumsChannel,
  { reconnect: _reconnect = false, loopsTrack = null } = {},
) => {
  ensureNodes(routing, mixer);
  // Always (re)wire — connect() is idempotent via try/catch, and row-count
  // growth adds edges that must attach even when the graph was already wired.
  wireEdges(routing);
  syncMixerParams(routing, rowParams, mixer, drumsChannel, loopsTrack);
};

export const getRowInput = (row) => {
  const node = nodeRegistry.get(`row-${row}-in`) ?? nodeRegistry.get(`track-${row}-in`);
  return node?.output ?? null;
};

export const getLoopSlotInput = (slotIndex) => {
  const node = nodeRegistry.get(`loop-${slotIndex}-in`);
  return node?.output ?? null;
};

export const getPartLoopsInput = () => {
  const node = nodeRegistry.get('part-loops');
  return node?.input ?? null;
};

export const syncPartLoopsMixer = (mixer) => {
  const part = nodeRegistry.get('part-loops');
  if (!part?.output) return;
  const vol = mixer?.muted ? 0 : (mixer?.volume ?? 1);
  setGain(part.output.gain, vol);
};

/** Instant part-drums bus gain (1 = unity; channel volume still applies on the edge). */
export const setPartDrumsGain = (gain) => {
  const part = nodeRegistry.get('part-drums');
  if (!part?.output) return;
  const g = part.output.gain;
  g.cancelScheduledValues(context.currentTime);
  g.setValueAtTime(gain, context.currentTime);
};

/** Fade part-drums in (loop-style mid-cycle join). */
export const fadePartDrumsIn = (fromTime, untilTime, toGain = 1) => {
  const part = nodeRegistry.get('part-drums');
  if (!part?.output) return;
  const g = part.output.gain;
  g.cancelScheduledValues(fromTime);
  g.setValueAtTime(0, fromTime);
  if (untilTime > fromTime + 0.001) {
    g.linearRampToValueAtTime(toGain, untilTime);
  } else {
    g.setValueAtTime(toGain, fromTime);
  }
};

export const resume = () =>
  context.state === 'suspended' || context.state === 'interrupted'
    ? context.resume()
    : Promise.resolve();

/**
 * Run `fn` immediately if the context is running; otherwise resume then run.
 * Avoids `resume().then(fn)` microtask delay on every MIDI/UI hit.
 */
export const whenRunning = (fn) => {
  if (context.state === 'suspended' || context.state === 'interrupted') {
    return context.resume().then(fn);
  }
  fn();
  return Promise.resolve();
};

const reversedBufferCache = new WeakMap();

const reversedBuffer = (buffer) => {
  const cached = reversedBufferCache.get(buffer);
  if (cached) return cached;
  const channels = buffer.numberOfChannels;
  const length = buffer.length;
  const out = context.createBuffer(channels, length, buffer.sampleRate);
  for (let c = 0; c < channels; c++) {
    const src = buffer.getChannelData(c);
    const dst = out.getChannelData(c);
    for (let i = 0, j = length - 1; i < length; i++, j--) dst[i] = src[j];
  }
  reversedBufferCache.set(buffer, out);
  return out;
};

/**
 * @param {AudioBuffer} buffer
 * @param {number} [when]
 * @param {number} [row]
 * @param {{ preview?: boolean, gain?: number, reverse?: boolean }} [meta]
 */
export const play = (buffer, when = context.currentTime, row = 0, meta = {}) => {
  const input = getRowInput(row);
  if (!input) return;

  const gain = meta.gain != null ? Math.max(0, Number(meta.gain)) : 1;
  if (gain <= 0) return;

  const source = context.createBufferSource();
  source.buffer = meta.reverse ? reversedBuffer(buffer) : buffer;

  if (gain < 1) {
    const g = context.createGain();
    g.gain.value = gain;
    source.connect(g);
    g.connect(input);
  } else {
    source.connect(input);
  }

  const entry = { source, when, row };
  scheduled.push(entry);
  source.onended = () => removeScheduled(entry);

  source.start(when);
  sampleTriggered$.next({
    when,
    duration: buffer.duration,
    row,
    ...meta,
  });
};

export const cancelScheduledAfter = (cutoff, row = null) => {
  for (let i = scheduled.length - 1; i >= 0; i--) {
    const { source, when, row: scheduledRow } = scheduled[i];
    if (when >= cutoff && (row == null || scheduledRow === row)) {
      try {
        source.stop(0);
      } catch (_) {
        /* already stopped */
      }
      scheduled.splice(i, 1);
    }
  }
};

export const cancelAllScheduled = () => {
  for (let i = scheduled.length - 1; i >= 0; i--) {
    try {
      scheduled[i].source.stop(0);
    } catch (_) {
      /* already stopped */
    }
  }
  scheduled.length = 0;
};

/** Total output latency (s): baseLatency + outputLatency — for UI sync with heard audio. */
export const getOutputLatency = (ctx = context) =>
  (ctx.baseLatency ?? 0) + (ctx.outputLatency ?? 0);

const LATENCY_PAD_MAX = 0.5;

let recordLatencyPad = RECORD_LATENCY_PAD_DEFAULT;

const clampLatencyPad = (seconds) => {
  const n = Number(seconds);
  if (!Number.isFinite(n)) return RECORD_LATENCY_PAD_DEFAULT;
  return Math.min(LATENCY_PAD_MAX, Math.max(0, n));
};

/** Current getUserMedia record pad (s). Debug slider can move this. */
export const getRecordLatencyPad = () => recordLatencyPad;

/** @param {number} seconds */
export const setRecordLatencyPad = (seconds) => {
  recordLatencyPad = clampLatencyPad(seconds);
  return recordLatencyPad;
};

/**
 * Loop-record skip for getUserMedia: monitor latency plus the record pad.
 * Native capture uses its own pad instead of this one.
 * UI playheads stay on `getOutputLatency`; this value is for trimming takes.
 * @param {AudioContext} [ctx]
 * @returns {number}
 */
export const getRecordLatencyCompensation = (ctx = context) =>
  getOutputLatency(ctx) + recordLatencyPad;

export { rowGain } from '../../state/drums';

if (typeof module !== 'undefined' && module.hot) {
  module.hot.dispose((data) => {
    data.nodeRegistry = nodeRegistry;
    data.edgeGains = edgeGains;
    data.wired = wired;
  });
}
