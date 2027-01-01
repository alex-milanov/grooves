import { div, button, label, input, i, span } from 'iblokz-snabbdom-helpers';
import { dispatch } from 'iblokz-state';
import { patch } from '../state';
import { sessionTogglePlay, sessionStop, anySessionActivity } from '../state/transport';
import timeSignature from './components/time-signature';

const BPM_MIN = 40;
const BPM_MAX = 300;
const BPM_DEBOUNCE_MS = 400;

const clampBpm = (value) => Math.min(BPM_MAX, Math.max(BPM_MIN, value));

let bpmCommitTimer = null;

const clearBpmTimer = () => {
  if (bpmCommitTimer != null) {
    clearTimeout(bpmCommitTimer);
    bpmCommitTimer = null;
  }
};

const commitBpm = (raw) => {
  const trimmed = String(raw ?? '').trim();
  if (trimmed === '') return false;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return false;
  dispatch(patch(['transport', 'bpm'], clampBpm(n)));
  return true;
};

const scheduleBpm = (raw) => {
  clearBpmTimer();
  bpmCommitTimer = setTimeout(() => {
    bpmCommitTimer = null;
    commitBpm(raw);
  }, BPM_DEBOUNCE_MS);
};

const flushBpm = (raw, fallback) => {
  clearBpmTimer();
  if (!commitBpm(raw) && fallback != null) {
    return String(fallback);
  }
  return null;
};

export default (state) => {
  const { playing, bpm } = state.transport ?? {};
  const tempo = bpm ?? 120;
  const canStop = anySessionActivity(state);

  return div('.site-transport', [
    button(
      '.transport-btn.play-toggle',
      {
        class: { active: playing },
        props: {
          type: 'button',
          title: playing ? 'Pause session' : 'Play session',
          'aria-label': playing ? 'Pause session' : 'Play session',
          'aria-pressed': String(playing),
        },
        on: { click: sessionTogglePlay },
      },
      [i(playing ? '.fa.fa-pause' : '.fa.fa-play')],
    ),
    button(
      '.transport-btn.stop',
      {
        props: {
          type: 'button',
          title: 'Stop session',
          'aria-label': 'Stop session',
          disabled: !canStop,
        },
        on: { click: sessionStop },
      },
      [i('.fa.fa-stop')],
    ),
    label('.transport-bpm', [
      span('.transport-bpm-label', 'BPM'),
      input({
        props: {
          type: 'number',
          min: BPM_MIN,
          max: BPM_MAX,
          step: 1,
          'aria-label': 'Tempo in BPM',
        },
        hook: {
          insert: (vnode) => {
            vnode.elm.value = String(tempo);
          },
          update: (_old, vnode) => {
            const el = vnode.elm;
            if (document.activeElement !== el) {
              el.value = String(tempo);
            }
          },
        },
        on: {
          input: (ev) => scheduleBpm(ev.target.value),
          change: (ev) => {
            const restored = flushBpm(ev.target.value, tempo);
            if (restored != null) ev.target.value = restored;
          },
          blur: (ev) => {
            const restored = flushBpm(ev.target.value, tempo);
            if (restored != null) ev.target.value = restored;
          },
          keydown: (ev) => {
            if (ev.key !== 'Enter') return;
            const restored = flushBpm(ev.target.value, tempo);
            if (restored != null) ev.target.value = restored;
            ev.target.blur();
          },
        },
      }),
    ]),
    label('.transport-sig', [
      span('.transport-sig-label', 'Sig.'),
      timeSignature({
        id: 'header',
        value: state.transport?.timeSignature ?? [4, 4],
        onChange: (next) => dispatch(patch(['transport', 'timeSignature'], next)),
      }),
    ]),
  ]);
};
