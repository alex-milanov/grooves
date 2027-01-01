/** Offline mix of drums + loops for Save → Bounce. */

import { context, resume, samples } from './audio';
import { getDrumsTrack, getRowParams, rowParamsMap, rowSample } from '../state/drums';
import { getLoopsTrack, getSlotParams, slotHasContent } from '../state/loops';
import { barCount, measuresList, stepsPerBar } from '../state/sequencer-measures';
import { barSeconds, stepTime } from '../util/transport-clock';
import { loopPlaybackRate, slotSourceBpm } from '../util/loop-tempo';
import {
  passesProb,
  stepOn,
  stepProb,
  stepRatchet,
  stepReverse,
  stepVel,
} from '../util/step-event';
import { bounceDurationSeconds, clampBounceMeasures } from '../util/bounce-length';
import { dampingFromDecay, FDN_WORKLET_NAME, fdnWorkletUrl } from './audio/reverb';

const cutoffToFreq = (cutoff, sampleRate) => {
  const minValue = 40;
  const maxValue = sampleRate / 2;
  const octaves = Math.log(maxValue / minValue) / Math.LN2;
  return maxValue * 2 ** (octaves * (cutoff - 1));
};

const panToStereo = (pan) => {
  const n = Number(pan);
  const ui = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5;
  return ui * 2 - 1;
};

const copyBuffer = (offline, buffer, reverse = false) => {
  const out = offline.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.getChannelData(c);
    if (!reverse) {
      out.copyToChannel(src, c);
    } else {
      const dst = out.getChannelData(c);
      for (let i = 0, j = src.length - 1; i < src.length; i++, j--) dst[i] = src[j];
    }
  }
  return out;
};

const makeStrip = (offline, params, dest, delayIn, reverbIn) => {
  const input = offline.createGain();
  const filter = offline.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoffToFreq(params.vcf?.cutoff ?? 1, offline.sampleRate);
  filter.Q.value = (params.vcf?.resonance ?? 0) * 30;
  const fader = offline.createGain();
  fader.gain.value = params.muted ? 0 : (params.volume ?? 0.85);
  const panner = offline.createStereoPanner();
  panner.pan.value = panToStereo(params.pan);
  input.connect(filter);
  filter.connect(fader);
  fader.connect(panner);
  panner.connect(dest);
  const delaySend = offline.createGain();
  delaySend.gain.value = params.sends?.delay ?? 0;
  panner.connect(delaySend);
  delaySend.connect(delayIn);
  const reverbSend = offline.createGain();
  reverbSend.gain.value = params.sends?.reverb ?? 0;
  panner.connect(reverbSend);
  reverbSend.connect(reverbIn);
  return input;
};

/**
 * Attach the live FDN processor to an offline context.
 * Each BaseAudioContext has its own AudioWorklet, so the realtime module load is not reused.
 */
const attachOfflineReverb = async (offline, prefs, dest) => {
  if (!offline.audioWorklet?.addModule) {
    throw new Error('AudioWorklet is unavailable for bounce reverb');
  }
  await offline.audioWorklet.addModule(fdnWorkletUrl()).catch((err) => {
    if (String(err?.message ?? err).includes('already')) return;
    throw err;
  });
  const node = new AudioWorkletNode(offline, FDN_WORKLET_NAME, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 2,
    channelCountMode: 'explicit',
  });
  node.parameters.get('t60').value = prefs.seconds ?? 3;
  node.parameters.get('damping').value = dampingFromDecay(prefs.decay ?? 2);
  node.connect(dest);
  return node;
};

/** Render `measures` of the current session to an AudioBuffer, including delay and reverb sends. */
export const renderBounce = async (state, measures) => {
  await resume();
  const count = clampBounceMeasures(measures, state);
  const duration = bounceDurationSeconds(state, count);
  const sampleRate = context.sampleRate || 44100;
  const frames = Math.max(1, Math.ceil(duration * sampleRate));
  const offline = new OfflineAudioContext(2, frames, sampleRate);

  const master = offline.createGain();
  master.gain.value = state.mixer?.master?.volume ?? 1;
  master.connect(offline.destination);

  const delay = offline.createDelay(2);
  const delayBus = state.mixer?.buses?.delay ?? {};
  delay.delayTime.value = delayBus.time ?? 0.375;
  const feedback = offline.createGain();
  feedback.gain.value = delayBus.feedback ?? 0.35;
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(master);

  const reverbIn = offline.createGain();
  reverbIn.connect(await attachOfflineReverb(offline, state.mixer?.buses?.reverb ?? {}, master));

  const drumsChannel = getDrumsTrack(state)?.channel ?? {};
  const drumsPart = offline.createGain();
  drumsPart.gain.value = drumsChannel.muted ? 0 : (drumsChannel.volume ?? 1);
  drumsPart.connect(master);

  const loopsChannel = getLoopsTrack(state)?.channel ?? {};
  const loopsPart = offline.createGain();
  loopsPart.gain.value = loopsChannel.muted ? 0 : (loopsChannel.volume ?? 1);
  loopsPart.connect(master);

  const rowParams = rowParamsMap(state);
  const rows = getDrumsTrack(state)?.rows ?? [];
  const rowInputs = rows.map((_, row) =>
    makeStrip(offline, getRowParams(rowParams, row), drumsPart, delay, reverbIn),
  );

  const steps = stepsPerBar(state);
  const dt = stepTime(state.transport?.bpm ?? 120, state.transport?.resolution ?? 16);
  const bars = Math.max(1, barCount(state));
  const pattern = measuresList(state);

  for (let measure = 0; measure < count; measure++) {
    const bar = measure % bars;
    const measureMap = pattern[bar] ?? {};
    for (let step = 0; step < steps; step++) {
      const when = measure * barSeconds(state.transport) + step * dt;
      for (let row = 0; row < rows.length; row++) {
        const cell = measureMap[row]?.[step];
        if (!stepOn(cell)) continue;
        const vel = stepVel(cell);
        if (vel <= 0) continue;
        if (!passesProb(stepProb(cell), measure)) continue;
        const assignment = rowSample(rows[row]);
        if (!assignment) continue;
        const buffer = samples.get(samples.key(assignment.kit, assignment.sample));
        if (!buffer) continue;
        const ratchet = stepRatchet(cell);
        const slice = dt / ratchet;
        for (let i = 0; i < ratchet; i++) {
          const source = offline.createBufferSource();
          source.buffer = copyBuffer(offline, buffer, stepReverse(cell));
          if (vel < 1) {
            const g = offline.createGain();
            g.gain.value = vel;
            source.connect(g);
            g.connect(rowInputs[row]);
          } else {
            source.connect(rowInputs[row]);
          }
          source.start(when + i * slice);
        }
      }
    }
  }

  const slots = getLoopsTrack(state)?.loop?.slots ?? [];
  slots.forEach((slot, slotIndex) => {
    if (!slotHasContent(slot)) return;
    const input = makeStrip(offline, getSlotParams(slot), loopsPart, delay, reverbIn);
    (slot.bufferKeys ?? []).forEach((key, layerIndex) => {
      const buffer = samples.get(key);
      if (!buffer) return;
      const source = offline.createBufferSource();
      source.buffer = copyBuffer(offline, buffer);
      source.loop = true;
      source.playbackRate.value = loopPlaybackRate(
        slotSourceBpm(slot, layerIndex),
        state.transport,
      );
      source.connect(input);
      source.start(0);
      source.stop(duration);
    });
  });

  return offline.startRendering();
};
