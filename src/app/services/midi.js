/**
 * Web MIDI controller input — scheme dispatch + sequencer record.
 * See planning/2026-11-08-03-midi-controller-input.md
 */

import { buffer, debounceTime, filter, map, share, throttleTime, withLatestFrom } from 'rxjs';
import { dispatch } from 'iblokz-state';
import { patch } from '../state';
import {
  connectMidiDevices,
  isMpkDawControlPort,
  midiPortConfig,
  MIDI_USE_FS_1_WL,
  MIDI_USE_GENERIC,
  MIDI_USE_MPK_MINI_IV,
  setMidiAccessError,
  setMidiSupported,
} from '../state/midi';
import { getDrumsRows, patchDrumRowNested, toggleDrumsRecording } from '../state/drums';
import { assignRowSample, selectRow, togglePanel } from '../state/sequencer';
import { sessionStop, sessionTogglePlay } from '../state/transport';
import {
  addLoopSlot,
  assignLoopSample,
  loopsClearAll,
  loopsSlotCount,
  loopBufferKey,
  patchSlotParam,
  selectLoopSlot,
  slotClear,
  slotStop,
  slotTogglePlayRec,
  toggleLoopPanel,
} from '../state/loops';
import { isLoopsWorkspace } from '../state/ui';
import {
  activateLibraryFocus,
  ensureLibrarySection,
  LOOPS_SECTION,
  relativeCcDelta,
  SAMPLES_SECTION,
  stepLibraryFocus,
} from '../util/library';
import { fitLibraryLoopToSlot } from '../util/loop-tempo';
import { init as midiInit, parseMidiMsg } from '../util/midi';
import { context, resume, samples } from './audio';
import { previewDrumRow, runDrumHit } from './drum-hit';
import mpkMiniIv from './midi/maps/mpk-mini-iv';
import fs1Wl from './midi/maps/fs-1-wl';
import generic from './midi/maps/generic';

const SCHEMES = {
  [MIDI_USE_MPK_MINI_IV]: mpkMiniIv,
  [MIDI_USE_FS_1_WL]: fs1Wl,
  [MIDI_USE_GENERIC]: generic,
};

const CC_THROTTLE_MS = 10;
const DBL_MS = 250;
const TRANSPORT_DEBOUNCE_MS = 350;
const DEFAULT_HOLD_MS = 600;

let state$Ref = null;
let lastTransportAt = 0;
const holdTimers = new Map();

const schemeOf = (state, input) => {
  const use = midiPortConfig(state, input).use;
  return SCHEMES[use] ?? generic;
};

const noteKey = (channel, number) => `${channel}:${number}`;
const ccKey = (channel, controller) => `${channel}:${controller}`;

const scale = (value, min, max) => min + value * (max - min);

/** Compact one-line MIDI debug for the JS console. */
const formatMidiDebug = (msg, inputName) => {
  const src = inputName ? ` ← ${inputName}` : '';
  if (msg.state === 'noteOn' || msg.state === 'noteOff') {
    const n = msg.note;
    const vel = msg.velocity != null ? ` vel=${msg.velocity}` : '';
    return `${msg.state} ch${msg.channel} ${n.key}${n.octave} (${n.number})${vel}${src}`;
  }
  if (msg.state === 'controller') {
    return `cc ch${msg.channel} #${msg.controller}=${msg.value}${src}`;
  }
  return `${msg.state} ch${msg.channel}${src}`;
};

const acceptTransport = () => {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastTransportAt < TRANSPORT_DEBOUNCE_MS) return false;
  lastTransportAt = now;
  return true;
};

const inputAllowed = (state, input) => midiPortConfig(state, input).enabled;

/** First drum row whose midi.note matches (wins over scheme loop bindings). */
export const findRowByMidiNote = (state, noteNumber) => {
  const rows = getDrumsRows(state) ?? [];
  return rows.findIndex((row) => row?.midi?.note === noteNumber);
};

const selectedLoopSlot = (state) => {
  const count = loopsSlotCount(state);
  if (count <= 0) return null;
  const cur = state.ui?.loops?.selectedSlot;
  if (cur != null && cur >= 0 && cur < count) return cur;
  dispatch(selectLoopSlot(0));
  return 0;
};

const stepLoopSlot = (state, delta) => {
  const count = loopsSlotCount(state);
  if (count <= 0) return;
  const cur = state.ui?.loops?.selectedSlot;
  if (cur == null) {
    dispatch(selectLoopSlot(0));
    return;
  }
  dispatch(selectLoopSlot((cur + delta + count * 10) % count));
};

/** Prev/next selection in the active sequencer (drum row or loop slot). */
const stepWorkspaceSelection = (state, delta) => {
  if (isLoopsWorkspace(state)) {
    const count = loopsSlotCount(state);
    if (count <= 0) return;
    const cur = state.ui?.loops?.selectedSlot;
    // First action with nothing selected → land on slot 0 (ignore delta).
    if (cur == null) {
      dispatch(selectLoopSlot(0));
      return;
    }
    dispatch(selectLoopSlot((cur + delta + count * 10) % count));
    return;
  }

  const rows = getDrumsRows(state) ?? [];
  const count = rows.length;
  if (count <= 0) return;
  const cur = state.ui?.drums?.selectedRow;
  if (cur == null) {
    dispatch(selectRow(0));
    return;
  }
  dispatch(selectRow((cur + delta + count * 10) % count));
};

const toggleWorkspacePanel = (state, panel) => {
  if (isLoopsWorkspace(state)) {
    dispatch(toggleLoopPanel(panel));
    return;
  }
  dispatch(togglePanel(panel));
};

/** Patch FX on the selected loop slot or drum row (selects 0 if none). */
const patchSelectionParam = (state, path, value) => {
  if (isLoopsWorkspace(state)) {
    let slot = state.ui?.loops?.selectedSlot;
    if (slot == null) {
      dispatch(selectLoopSlot(0));
      slot = 0;
    }
    dispatch(patchSlotParam(slot, path, value));
    return;
  }

  let row = state.ui?.drums?.selectedRow;
  if (row == null) {
    dispatch(selectRow(0));
    row = 0;
  }
  dispatch(patchDrumRowNested(row, path, value));
};

const assignLoopFromLibrary = (slotIndex, kit, sample) => {
  const buffer = samples.get(samples.key(kit, sample));
  if (!buffer) {
    console.warn('midi: loop sample not loaded', kit, sample);
    return;
  }
  dispatch((s) => {
    const fitted = fitLibraryLoopToSlot(context, buffer, s.transport);
    const key = loopBufferKey(slotIndex, 0);
    samples.set(key, fitted.buffer);
    return assignLoopSample(slotIndex, {
      bufferKey: key,
      sourceBpm: fitted.sourceBpm,
      duration: fitted.duration,
      kit,
      sample,
    })(s);
  });
};

/** Open library for the active workspace and ensure the right section. */
const openLibraryForWorkspace = (state) => {
  if (isLoopsWorkspace(state)) {
    let next = state.ui?.loops?.selectedSlot == null ? selectLoopSlot(0)(state) : state;
    const panels = next.ui?.loops?.panels ?? {};
    return {
      ...next,
      ui: {
        ...next.ui,
        loops: {
          ...next.ui.loops,
          panels: {
            ...panels,
            library: true,
            settings: !!panels.settings && !next.viewport?.mobile,
          },
        },
      },
      library: ensureLibrarySection(next.library, LOOPS_SECTION),
    };
  }

  let next = state.ui?.drums?.selectedRow == null ? selectRow(0)(state) : state;
  const panels = next.ui?.drums?.panels ?? {};
  return {
    ...next,
    ui: {
      ...next.ui,
      drums: {
        ...next.ui.drums,
        panels: {
          ...panels,
          library: true,
          settings: !!panels.settings && !next.viewport?.mobile,
        },
      },
    },
    library: ensureLibrarySection(next.library, SAMPLES_SECTION),
  };
};

const browseLibrary = (_state, value) => {
  const delta = relativeCcDelta(value);
  if (!delta) return;
  dispatch((s) => {
    const open = openLibraryForWorkspace(s);
    return { ...open, library: stepLibraryFocus(open.library, delta) };
  });
};

const selectLibraryFocus = (_state) => {
  let assigned = null;
  dispatch((s) => {
    const open = openLibraryForWorkspace(s);
    const { library, sample } = activateLibraryFocus(open.library);
    assigned = sample ?? null;
    return { ...open, library };
  });

  if (!assigned) return;
  const s = state$Ref?.getValue();
  if (!s) return;
  if (isLoopsWorkspace(s)) {
    const slotIndex = s.ui?.loops?.selectedSlot;
    if (slotIndex == null) return;
    assignLoopFromLibrary(slotIndex, assigned.kit, assigned.sample);
    return;
  }
  const row = s.ui?.drums?.selectedRow;
  if (row == null) return;
  dispatch(assignRowSample(row, assigned.kit, assigned.sample));
  previewDrumRow(state$Ref?.getValue() ?? s, row);
};

const runCommand = (state, cmd) => {
  if (!cmd?.type) return;

  switch (cmd.type) {
    case 'session.togglePlay':
      if (!acceptTransport()) return;
      resume().then(() => sessionTogglePlay());
      return;
    case 'session.play':
      if (!acceptTransport()) return;
      resume().then(() => sessionTogglePlay());
      return;
    case 'session.stop':
      if (!acceptTransport()) return;
      sessionStop();
      return;
    case 'loops.playRec':
      resume().then(() => dispatch(slotTogglePlayRec(cmd.slot)));
      return;
    case 'loops.stop':
      dispatch(slotStop(cmd.slot));
      return;
    case 'loops.clear':
      dispatch(slotClear(cmd.slot));
      return;
    case 'loops.playRecSelected': {
      const slot = selectedLoopSlot(state);
      if (slot == null) return;
      resume().then(() => dispatch(slotTogglePlayRec(slot)));
      return;
    }
    case 'loops.stopSelected': {
      const slot = selectedLoopSlot(state);
      if (slot == null) return;
      dispatch(slotStop(slot));
      return;
    }
    case 'loops.clearSelected': {
      const slot = selectedLoopSlot(state);
      if (slot == null) return;
      dispatch(slotClear(slot));
      return;
    }
    case 'loops.nextSlot':
      stepLoopSlot(state, 1);
      return;
    case 'loops.addSlot':
      dispatch((s) => {
        const before = loopsSlotCount(s);
        const next = addLoopSlot(s);
        const after = loopsSlotCount(next);
        return after > before ? selectLoopSlot(after - 1)(next) : next;
      });
      return;
    case 'loops.clearAll':
      dispatch(loopsClearAll);
      return;
    case 'drums.preview':
      runDrumHit(state, cmd.row);
      return;
    case 'drums.select':
      dispatch(selectRow(cmd.row));
      return;
    case 'drums.toggleRecord':
      if (!acceptTransport()) return;
      dispatch(toggleDrumsRecording);
      return;
    case 'ui.prev':
      stepWorkspaceSelection(state, -1);
      return;
    case 'ui.next':
      stepWorkspaceSelection(state, 1);
      return;
    case 'ui.toggleLibrary':
      toggleWorkspacePanel(state, 'library');
      return;
    case 'ui.toggleSettings':
      toggleWorkspacePanel(state, 'settings');
      return;
    case 'library.browse':
      browseLibrary(state, cmd.value);
      return;
    case 'library.select':
      selectLibraryFocus(state);
      return;
    case 'selection.volume':
      patchSelectionParam(state, ['volume'], cmd.value);
      return;
    case 'selection.cutoff':
      patchSelectionParam(state, ['vcf', 'cutoff'], cmd.value);
      return;
    case 'selection.resonance':
      patchSelectionParam(state, ['vcf', 'resonance'], cmd.value);
      return;
    case 'selection.reverb':
      patchSelectionParam(state, ['sends', 'reverb'], cmd.value);
      return;
    case 'selection.delay':
      patchSelectionParam(state, ['sends', 'delay'], cmd.value);
      return;
    case 'loops.gain':
      dispatch(patchSlotParam(cmd.slot, ['volume'], cmd.value));
      return;
    case 'mixer.master':
      dispatch(patch(['mixer', 'master', 'volume'], cmd.value));
      return;
    case 'transport.bpm': {
      const min = cmd.min ?? 60;
      const max = cmd.max ?? 200;
      const bpm = Math.round(scale(cmd.value, min, max));
      dispatch(patch(['transport', 'bpm'], bpm));
      return;
    }
    case 'drums.rowGain': {
      const row = state.ui?.drums?.selectedRow;
      if (row == null) return;
      dispatch(patchDrumRowNested(row, ['volume'], cmd.value));
      return;
    }
    case 'drums.vcfCutoff': {
      const row = state.ui?.drums?.selectedRow;
      if (row == null) return;
      dispatch(patchDrumRowNested(row, ['vcf', 'cutoff'], cmd.value));
      return;
    }
    default:
      return;
  }
};

const isBankAPad = (scheme, channel, number) =>
  scheme.id === MIDI_USE_MPK_MINI_IV &&
  channel === 10 &&
  number >= (scheme.BANK_A_NOTE_MIN ?? 36) &&
  number <= (scheme.BANK_A_NOTE_MAX ?? 43);

const handleNoteOn = (state, msg, input, { dbl = false } = {}) => {
  const scheme = schemeOf(state, input);
  const number = msg.note?.number;
  const channel = msg.channel;
  if (number == null) return;

  if (dbl) {
    const cmd = scheme.dblNotes?.[noteKey(channel, number)];
    if (cmd) runCommand(state, cmd);
    return;
  }

  // Bank A (36–43): fixed scheme map (triggers + UI) — ignore rows[].midi.note.
  if (isBankAPad(scheme, channel, number)) {
    const cmd = scheme.notes?.[noteKey(channel, number)];
    if (cmd) runCommand(state, { ...cmd, velocity: msg.velocity });
    return;
  }

  // Elsewhere: row MIDI note wins (e.g. note 45 → drums over Bank B loop).
  const row = findRowByMidiNote(state, number);
  if (row >= 0) {
    runDrumHit(state, row, { velocity: msg.velocity });
    return;
  }

  const cmd = scheme.notes?.[noteKey(channel, number)];
  if (cmd) runCommand(state, { ...cmd, velocity: msg.velocity });
};

const clearHoldTimers = () => {
  holdTimers.forEach((timer) => clearTimeout(timer.id));
  holdTimers.clear();
};

const buttonHoldKey = (input, channel, controller) =>
  `${input?.id || input?.name || 'in'}:${channel}:${controller}`;

/** Tap on short release; hold fires once the pedal stays down past the threshold. */
const handleButton = (state, msg, input, scheme, binding) => {
  const key = buttonHoldKey(input, msg.channel, msg.controller);
  const pressed = msg.value > 0;
  if (pressed) {
    if (holdTimers.has(key)) return;
    const holdMs = scheme.HOLD_MS ?? DEFAULT_HOLD_MS;
    const timer = {
      held: false,
      id: setTimeout(() => {
        let current = holdTimers.get(key);
        if (!current) return;
        current.held = true;
        const latest = state$Ref?.getValue() ?? state;
        if (binding.hold) runCommand(latest, binding.hold);
      }, holdMs),
    };
    holdTimers.set(key, timer);
    return;
  }

  const timer = holdTimers.get(key);
  if (!timer) return;
  clearTimeout(timer.id);
  holdTimers.delete(key);
  if (!timer.held && binding.tap) runCommand(state, binding.tap);
};

const handleController = (state, msg, input) => {
  const scheme = schemeOf(state, input);
  const key = ccKey(msg.channel, msg.controller);
  const binding = scheme.buttons?.[key];
  if (binding) {
    handleButton(state, msg, input, scheme, binding);
    return;
  }
  const fromDaw = scheme.id === MIDI_USE_MPK_MINI_IV && isMpkDawControlPort(input?.name);
  const cmd = fromDaw ? scheme.dawControllers?.[key] : scheme.controllers?.[key];
  if (!cmd) return;
  // Hardware transport buttons send press (127) + release (0).
  if (cmd.button && !(msg.value > 0)) return;
  runCommand(state, { ...cmd, value: msg.value });
};

let onStop = () => {};
export const stop = () => onStop();

export const start = ({ state$ }) => {
  stop();

  state$Ref = state$;
  lastTransportAt = 0;
  clearHoldTimers();
  let subs = [];

  const { devices$, msg$, supported } = midiInit();

  if (!supported) {
    dispatch(setMidiSupported(false));
    onStop = () => {
      state$Ref = null;
      onStop = () => {};
    };
    return;
  }

  dispatch(setMidiSupported(true));

  subs.push(
    devices$.subscribe({
      next: ({ inputs, outputs }) => {
        dispatch(connectMidiDevices({ inputs, outputs }));
      },
      error: (err) => {
        dispatch(setMidiAccessError(err));
      },
    }),
  );

  const parsed$ = msg$.pipe(
    map((raw) => ({ msg: parseMidiMsg(raw.msg), raw })),
    filter(({ msg }) => !!msg.state),
    withLatestFrom(state$),
    filter(([{ raw }, state]) => inputAllowed(state, raw.input)),
    map(([{ msg, raw }, state]) => ({ msg, raw, state })),
    share(),
  );

  const noteOn$ = parsed$.pipe(
    filter(({ msg }) => msg.state === 'noteOn'),
    share(),
  );

  subs.push(
    noteOn$.subscribe(({ msg, raw, state }) => {
      handleNoteOn(state, msg, raw.input, { dbl: false });
      console.debug('[midi]', formatMidiDebug(msg, raw.input?.name));
    }),
  );

  subs.push(
    noteOn$
      .pipe(
        buffer(noteOn$.pipe(debounceTime(DBL_MS))),
        filter(
          (list) =>
            list.length === 2 &&
            list[0].msg.note?.number === list[1].msg.note?.number &&
            list[0].msg.channel === list[1].msg.channel,
        ),
        map((list) => list[0]),
      )
      .subscribe(({ msg, raw, state }) => {
        console.debug('[midi] dbl', formatMidiDebug(msg, raw.input?.name));
        handleNoteOn(state, msg, raw.input, { dbl: true });
      }),
  );

  const controller$ = parsed$.pipe(
    filter(({ msg }) => msg.state === 'controller'),
    share(),
  );

  subs.push(
    controller$
      .pipe(
        filter(({ msg, raw, state }) => {
          const scheme = schemeOf(state, raw.input);
          return !!scheme.buttons?.[ccKey(msg.channel, msg.controller)];
        }),
      )
      .subscribe(({ msg, raw, state }) => {
        console.debug('[midi]', formatMidiDebug(msg, raw.input?.name));
        handleController(state, msg, raw.input);
      }),
  );

  subs.push(
    controller$
      .pipe(
        filter(({ msg, raw, state }) => {
          const scheme = schemeOf(state, raw.input);
          return !scheme.buttons?.[ccKey(msg.channel, msg.controller)];
        }),
        throttleTime(CC_THROTTLE_MS),
      )
      .subscribe(({ msg, raw, state }) => {
        console.debug('[midi]', formatMidiDebug(msg, raw.input?.name));
        handleController(state, msg, raw.input);
      }),
  );

  onStop = () => {
    subs.forEach((sub) => sub.unsubscribe());
    clearHoldTimers();
    state$Ref = null;
    onStop = () => {};
  };
};

/** Retry after denial / missing permission (re-starts access). */
export const retryAccess = () => {
  if (!state$Ref) return;
  start({ state$: state$Ref });
};

export const getScheme = (id = MIDI_USE_MPK_MINI_IV) => SCHEMES[id] ?? generic;

export const listSchemes = () =>
  [generic, mpkMiniIv, fs1Wl].map((scheme) => ({ id: scheme.id, label: scheme.label }));

export default {
  start,
  stop,
  retryAccess,
  findRowByMidiNote,
  getScheme,
};
