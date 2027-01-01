import { asyncScheduler, distinctUntilChanged, map, throttleTime } from 'rxjs';
import { dispatch } from 'iblokz-state';
import { patch } from '../state';
import { getDrumsTrack, getRowParams, rowParamsMap } from '../state/drums';
import { getLoopsTrack, getSlotParams } from '../state/loops';
import { routingMatchingTracks } from '../util/routing';
import { applyRouting, syncMixerParams } from './audio';

/** Cap live FX/mixer writes to about one animation frame. */
const MIXER_PARAM_THROTTLE_MS = 16;

let onStop = () => {};
export const stop = () => onStop();

const loopSlotMix = (loopsTrack) =>
  (loopsTrack?.loop?.slots ?? []).map((slot) => {
    const params = getSlotParams(slot);
    return {
      volume: params.volume,
      muted: params.muted,
      pan: params.pan,
      cutoff: params.vcf.cutoff,
      resonance: params.vcf.resonance,
      reverb: params.sends.reverb,
      delay: params.sends.delay,
    };
  });

const mixerSnap = (state) => {
  const routing = routingMatchingTracks(state);
  const loopsTrack = getLoopsTrack(state);
  const drumsTrack = getDrumsTrack(state);
  return {
    routing,
    routingDirty: routing !== state.routing,
    rowCount: drumsTrack?.rows?.length ?? 0,
    slotCount: loopsTrack?.loop?.slots?.length ?? 0,
    rowParams: rowParamsMap(state),
    mixer: state.mixer,
    drumsChannel: drumsTrack?.channel,
    loopsTrack,
    loopMix: loopSlotMix(loopsTrack),
    loopsChannel: loopsTrack?.channel,
  };
};

const sameRowParams = (a, b) => {
  const aKeys = Object.keys(a ?? {});
  const bKeys = Object.keys(b ?? {});
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => {
    const pa = getRowParams(a, key);
    const pb = getRowParams(b, key);
    return (
      pa.volume === pb.volume &&
      pa.muted === pb.muted &&
      pa.pan === pb.pan &&
      pa.vcf.cutoff === pb.vcf.cutoff &&
      pa.vcf.resonance === pb.vcf.resonance &&
      pa.sends.reverb === pb.sends.reverb &&
      pa.sends.delay === pb.sends.delay
    );
  });
};

const sameChannel = (a, b) =>
  (a?.volume ?? 1) === (b?.volume ?? 1) &&
  !!a?.muted === !!b?.muted &&
  (a?.sends?.reverb ?? 0) === (b?.sends?.reverb ?? 0) &&
  (a?.sends?.delay ?? 0) === (b?.sends?.delay ?? 0);

const sameLoopMix = (a, b) => {
  if ((a?.length ?? 0) !== (b?.length ?? 0)) return false;
  return (a ?? []).every((slot, i) => {
    const other = b[i];
    return (
      slot.volume === other.volume &&
      slot.muted === other.muted &&
      slot.pan === other.pan &&
      slot.cutoff === other.cutoff &&
      slot.resonance === other.resonance &&
      slot.reverb === other.reverb &&
      slot.delay === other.delay
    );
  });
};

const sameMixerBuses = (a, b) =>
  (a?.master?.volume ?? 1) === (b?.master?.volume ?? 1) &&
  (a?.buses?.reverb?.seconds ?? 3) === (b?.buses?.reverb?.seconds ?? 3) &&
  (a?.buses?.reverb?.decay ?? 2) === (b?.buses?.reverb?.decay ?? 2) &&
  (a?.buses?.delay?.time ?? 0.375) === (b?.buses?.delay?.time ?? 0.375) &&
  (a?.buses?.delay?.feedback ?? 0.35) === (b?.buses?.delay?.feedback ?? 0.35);

const sameGraph = (a, b) =>
  a.routing === b.routing && a.rowCount === b.rowCount && a.slotCount === b.slotCount;

const sameParams = (a, b) =>
  sameRowParams(a.rowParams, b.rowParams) &&
  sameMixerBuses(a.mixer, b.mixer) &&
  sameChannel(a.drumsChannel, b.drumsChannel) &&
  sameLoopMix(a.loopMix, b.loopMix) &&
  sameChannel(a.loopsChannel, b.loopsChannel);

const applySnap = (snap, { wire = false } = {}) => {
  if (snap.routingDirty) {
    dispatch(patch(['routing'], snap.routing));
  }
  if (wire || snap.routingDirty) {
    applyRouting(snap.routing, snap.rowParams, snap.mixer, snap.drumsChannel, {
      loopsTrack: snap.loopsTrack,
    });
    return;
  }
  syncMixerParams(snap.routing, snap.rowParams, snap.mixer, snap.drumsChannel, snap.loopsTrack);
};

export const start = ({ state$ }) => {
  const subs = [];

  applySnap(mixerSnap(state$.getValue()), { wire: true });

  const snap$ = state$.pipe(map(mixerSnap));

  subs.push(
    snap$.pipe(distinctUntilChanged(sameGraph)).subscribe((snap) => {
      applySnap(snap, { wire: true });
    }),
  );

  subs.push(
    snap$
      .pipe(
        distinctUntilChanged(sameParams),
        throttleTime(MIXER_PARAM_THROTTLE_MS, asyncScheduler, { leading: true, trailing: true }),
      )
      .subscribe((snap) => {
        applySnap(snap);
      }),
  );

  onStop = () => {
    subs.forEach((sub) => sub.unsubscribe());
  };
};

export default {
  start,
  stop,
};
