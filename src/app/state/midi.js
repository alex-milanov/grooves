/** MIDI controller input state (device stubs + per-input use). */

import { obj } from 'iblokz-data';

export const MIDI_USE_GENERIC = 'generic';
export const MIDI_USE_MPK_MINI_IV = 'mpk-mini-iv';
export const MIDI_USE_FS_1_WL = 'fs-1-wl';

export const MIDI_USES = [
  MIDI_USE_GENERIC,
  MIDI_USE_MPK_MINI_IV,
  MIDI_USE_FS_1_WL,
];

export const MIDI_USE_LABELS = {
  [MIDI_USE_GENERIC]: 'Generic',
  [MIDI_USE_MPK_MINI_IV]: 'MPK mini MK4',
  [MIDI_USE_FS_1_WL]: 'FS-1-WL',
};

const STORAGE_KEY = 'grooves-midi-ports';

/** Stable port key: Web MIDI ids can change across sessions, names usually do not. */
export const midiPortKey = (input) =>
  String(input?.name || input?.id || '').trim();

export const detectMidiUse = (name = '') => {
  if (/FS-1-WL/i.test(name)) return MIDI_USE_FS_1_WL;
  if (/MPK Mini IV/i.test(name)) return MIDI_USE_MPK_MINI_IV;
  return MIDI_USE_GENERIC;
};

const normalizeUse = (use) =>
  MIDI_USES.includes(use) ? use : MIDI_USE_GENERIC;

const normalizePort = (port, name) => ({
  enabled: port?.enabled !== false,
  use: normalizeUse(port?.use ?? detectMidiUse(name)),
});

export const readStoredMidiPorts = () => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(
      Object.entries(parsed).map(([name, port]) => [name, normalizePort(port, name)]),
    );
  } catch (_) {
    return {};
  }
};

export const writeStoredMidiPorts = (ports = {}) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ports));
  } catch (_) {
    /* ignore quota / private mode */
  }
};

/**
 * Keep saved choices, and auto-assign a use the first time a name appears.
 * Disconnected ports stay in the map so a later reconnect restores the same row.
 */
export const syncMidiPorts = (ports = {}, inputs = []) => {
  const next = { ...ports };
  inputs.forEach((input) => {
    const key = midiPortKey(input);
    if (!key || next[key]) return;
    next[key] = { enabled: true, use: detectMidiUse(key) };
  });
  return next;
};

export const initialMidi = () => ({
  supported: null, // null | true | false
  accessError: null,
  devices: { inputs: [], outputs: [] },
  ports: readStoredMidiPorts(),
});

const deviceStub = (d) => ({ id: d.id, name: d.name || d.id });

export const setMidiSupported = (supported) => (state) =>
  obj.patch(state, 'midi', {
    ...(state.midi ?? initialMidi()),
    supported,
    accessError: supported ? null : (state.midi?.accessError ?? null),
  });

export const setMidiAccessError = (accessError) => (state) =>
  obj.patch(state, 'midi', {
    ...(state.midi ?? initialMidi()),
    supported: false,
    accessError: accessError ? String(accessError.message || accessError) : null,
  });

/** Replace device stub lists and auto-assign any newly seen input names. */
export const connectMidiDevices =
  ({ inputs = [], outputs = [] }) =>
  (state) => {
    const midi = state.midi ?? initialMidi();
    const ports = syncMidiPorts(midi.ports, inputs);
    writeStoredMidiPorts(ports);
    return obj.patch(state, 'midi', {
      ...midi,
      devices: {
        inputs: inputs.map(deviceStub),
        outputs: outputs.map(deviceStub),
      },
      ports,
    });
  };

export const setMidiPortEnabled = (name, enabled) => (state) => {
  const midi = state.midi ?? initialMidi();
  const key = String(name || '').trim();
  if (!key) return state;
  const ports = {
    ...midi.ports,
    [key]: {
      ...normalizePort(midi.ports?.[key], key),
      enabled: !!enabled,
    },
  };
  writeStoredMidiPorts(ports);
  return obj.patch(state, 'midi', { ...midi, ports });
};

export const setMidiPortUse = (name, use) => (state) => {
  const midi = state.midi ?? initialMidi();
  const key = String(name || '').trim();
  if (!key) return state;
  const ports = {
    ...midi.ports,
    [key]: {
      ...normalizePort(midi.ports?.[key], key),
      use: normalizeUse(use),
    },
  };
  writeStoredMidiPorts(ports);
  return obj.patch(state, 'midi', { ...midi, ports });
};

export const midiPortConfig = (state, input) => {
  const key = midiPortKey(input);
  const stored = state?.midi?.ports?.[key];
  return stored ? normalizePort(stored, key) : { enabled: true, use: detectMidiUse(key) };
};

/**
 * Transport / screen controls live on DAW Port (or generic Software Control),
 * not the performance MIDI Port.
 */
export const isMpkDawControlPort = (name = '') =>
  /DAW Port|Software Control/i.test(name);

export default {
  initialMidi,
  setMidiSupported,
  setMidiAccessError,
  connectMidiDevices,
  setMidiPortEnabled,
  setMidiPortUse,
  midiPortConfig,
  midiPortKey,
  detectMidiUse,
  syncMidiPorts,
  isMpkDawControlPort,
  MIDI_USE_GENERIC,
  MIDI_USE_MPK_MINI_IV,
  MIDI_USE_FS_1_WL,
  MIDI_USES,
  MIDI_USE_LABELS,
};
