import { obj } from 'iblokz-data';
import {
  div, span, ul, li,
  header, h2,
  button, label, input, select, option,
  fieldset, legend
} from 'iblokz-snabbdom-helpers';
import { dispatch } from 'iblokz-state';
import {
  INPUT_GAIN_DB_DEFAULT,
  INPUT_GAIN_DB_MAX,
  INPUT_GAIN_DB_MIN,
  SETTINGS_TAB_AUDIO,
  SETTINGS_TAB_MIDI,
  SETTINGS_TAB_RECORDING,
  SETTINGS_TAB_SESSION,
  setRecordingInputGainDb,
  setSettingsTab,
} from '../../state/settings';
import {
  MIDI_USES,
  MIDI_USE_LABELS,
  midiPortConfig,
  midiPortKey,
  setMidiPortEnabled,
  setMidiPortUse,
} from '../../state/midi';
import { getLoopsTrack, setLoopsInput } from '../../state/loops';
import { getScheme, retryAccess } from '../../services/midi';
import {
  canToggleLoadMode,
  getHmrUrl,
  isHmrLoadMode,
  toggleLoadMode,
  writeStoredHmrUrl,
  DEFAULT_HMR_PORT,
} from '../../util/load-mode';
import { isCapacitorAndroid } from '../../util/capacitor-env';
import inputLevel from '../components/input-level';

const SETTINGS_TABS = [
  { id: SETTINGS_TAB_RECORDING, label: 'Recording' },
  { id: SETTINGS_TAB_MIDI, label: 'MIDI' },
  { id: SETTINGS_TAB_AUDIO, label: 'Audio' },
  { id: SETTINGS_TAB_SESSION, label: 'Session' },
];

const formatDb = (db) => {
  const rounded = Math.round(db * 10) / 10;
  const n = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${rounded > 0 ? '+' : ''}${n} dB`;
};

const placeholder = (title, blurb) =>
  div('.settings-pane-placeholder', [span('.settings-pane-blurb', blurb)]);

const recordingPane = (state) => {
  const gainDb = state.settings?.recording?.inputGainDb ?? INPUT_GAIN_DB_DEFAULT;
  const inputId = getLoopsTrack(state)?.loop?.inputId ?? 'default';
  const devices = (state.devices ?? []).filter((d) => d.kind === 'audioinput');
  return div('.settings-pane.recording', [
    div('.settings-recording-input', [
      span('.settings-recording-label', 'Input'),
      select(
        {
          props: {
            value: inputId,
            'aria-label': 'Input source',
          },
          on: {
            change: (ev) => dispatch(setLoopsInput(ev.target.value)),
          },
        },
        [
          option({ props: { value: 'default' } }, 'Default input'),
          ...devices.map((d) =>
            option(
              { props: { value: d.deviceId } },
              d.label || `Input ${d.deviceId.slice(0, 6)}`,
            ),
          ),
        ],
      ),
      inputLevel('.settings-recording-level'),
      div('.settings-recording-gain-row', [
        span('.settings-recording-label', 'Gain'),
        span('.settings-recording-gain-value', formatDb(gainDb)),
      ]),
      input({
        props: {
          type: 'range',
          min: INPUT_GAIN_DB_MIN,
          max: INPUT_GAIN_DB_MAX,
          step: 0.5,
          value: gainDb,
          'aria-label': 'Input gain',
        },
        on: { input: (ev) => dispatch(setRecordingInputGainDb(Number(ev.target.value))) },
      }),
    ]),
  ]);
};

const midiInputRows = (state) => {
  const midi = state.midi ?? {};
  const inputs = midi.devices?.inputs ?? [];
  const ports = midi.ports ?? {};
  const connected = new Set(inputs.map((input) => midiPortKey(input)));
  return [
    ...inputs.map((input) => ({
      key: midiPortKey(input),
      name: input.name || input.id,
      connected: true,
    })),
    ...Object.keys(ports)
      .filter((key) => key && !connected.has(key))
      .map((key) => ({ key, name: key, connected: false })),
  ];
};

const midiPane = (state) => {
  const midi = state.midi ?? {};
  const supported = midi.supported;
  const rows = midiInputRows(state);
  const legendUses = [
    ...new Set(
      rows
        .filter((row) => row.connected && midiPortConfig(state, row).enabled)
        .map((row) => midiPortConfig(state, row).use),
    ),
  ];

  if (supported === false) {
    return div('.settings-pane.midi', [
      span(
        '.settings-pane-blurb',
        midi.accessError
          ? `MIDI access failed: ${midi.accessError}`
          : 'Web MIDI is not available in this browser (Chrome / Edge recommended).',
      ),
      button(
        '.settings-retry',
        {
          props: { type: 'button' },
          on: { click: () => retryAccess() },
        },
        'Retry',
      ),
    ]);
  }

  return div('.settings-pane.midi', [
    ...(supported == null ? [span('.settings-pane-blurb', 'Requesting MIDI access…')] : []),
    rows.length
      ? ul(
          '.settings-midi-inputs',
          rows.map((row) => {
            const port = midiPortConfig(state, row);
            return li(
              '.settings-midi-input',
              { class: { disconnected: !row.connected, disabled: !port.enabled } },
              [
                button(
                  '.settings-midi-toggle',
                  {
                    class: { active: port.enabled },
                    props: {
                      type: 'button',
                      'aria-pressed': String(port.enabled),
                      'aria-label': `${port.enabled ? 'Disable' : 'Enable'} ${row.name}`,
                    },
                    on: { click: () => dispatch(setMidiPortEnabled(row.key, !port.enabled)) },
                  },
                  port.enabled ? 'On' : 'Off',
                ),
                span(
                  '.settings-midi-name',
                  [].concat(
                    row.name,
                    row.connected ? [] : [span('.settings-midi-status', 'offline')],
                  ),
                ),
                select(
                  {
                    props: {
                      value: port.use,
                      'aria-label': `Use ${row.name} as`,
                    },
                    on: {
                      change: (ev) => dispatch(setMidiPortUse(row.key, ev.target.value)),
                    },
                  },
                  MIDI_USES.map((use) =>
                    option({ props: { value: use } }, MIDI_USE_LABELS[use] || use),
                  ),
                ),
              ],
            );
          }),
        )
      : span('.settings-pane-blurb', 'No MIDI inputs yet — connect a controller and grant MIDI access.'),
    ...legendUses.map((use) =>
      ul(
        '.settings-midi-legend',
        (getScheme(use).legend ?? []).map((line) => li(line)),
      ),
    ),
    span(
      '.settings-pane-blurb',
      'Each input stays live. Known devices auto-assign; you can change the use or turn a port off.',
    ),
  ]);
};

const sessionPane = () => {
  if (!canToggleLoadMode()) {
    return placeholder(
      'Session',
      'Defaults for BPM, count-in, and quantize — coming soon. (HMR toggle is Cap-only.)',
    );
  }

  const hmr = isHmrLoadMode();
  const url = getHmrUrl();

  return div('.settings-pane.session', [
    span(
      '.settings-pane-blurb',
      hmr
        ? 'Running from Parcel HMR. Switch to the packaged shell when the PC server is down.'
        : 'Running packaged (static). Set the Parcel URL, start ./bin/start.sh on the PC, then switch to HMR.',
    ),
    label('.settings-field', [
      span('.settings-field-label', 'HMR URL'),
      input({
        props: {
          type: 'url',
          value: url,
          placeholder: `http://192.168.x.x:${DEFAULT_HMR_PORT}/`,
          'aria-label': 'Parcel HMR URL',
        },
        on: {
          change: (ev) => writeStoredHmrUrl(ev.target.value.trim()),
          blur: (ev) => writeStoredHmrUrl(ev.target.value.trim()),
        },
      }),
    ]),
    button(
      '.settings-action',
      {
        props: { type: 'button' },
        on: {
          click: () => {
            Promise.resolve(toggleLoadMode()).then((result) => {
              if (!result.ok && result.reason) window.alert?.(result.reason);
            });
          },
        },
      },
      hmr ? 'Switch to static (packaged)' : 'Switch to HMR (Parcel)',
    ),
  ]);
};

/** WebView often returns devices with empty labels until mic permission. */
const deviceLabel = (d, { paired } = {}) =>
  d.label ||
  (d.deviceId === 'default' || d.deviceId === 'communications'
    ? paired
      ? 'Default'
      : `Default ${d.kind === 'audiooutput' ? 'output' : 'input'}`
    : d.deviceId?.slice?.(0, 12) || d.kind || 'Unknown');

const audioPane = (state) => {
  const devices = state.devices ?? [];
  // Cap/Android: MediaDevices rows are communication routes (in+out together),
  // not independent I/O — show one Devices list (prefer audioinput).
  if (isCapacitorAndroid()) {
    const routes = devices.filter((d) => d.kind === 'audioinput');
    return div('.settings-pane.settings-pane-audio', [
      span(
        '.settings-pane-blurb',
        'On Android these are system routes — choosing one switches capture and playback together.',
      ),
      fieldset([
        legend('Devices'),
        routes.length
          ? ul(routes.map((d) => li(deviceLabel(d, { paired: true }))))
          : span('.settings-pane-blurb', 'No devices yet — grant mic access or wait for enumerate.'),
      ]),
    ]);
  }

  const inputs = devices.filter((d) => d.kind === 'audioinput');
  const outputs = devices.filter((d) => d.kind === 'audiooutput');
  return div('.settings-pane.settings-pane-audio', [
    div('.btn-group.w-100', [
      button('.btn.btn-secondary.active', 'Separate'),
      button('.btn.btn-secondary', 'Grouped'),
    ]),
    fieldset([
      legend('Inputs'),
      inputs.length
        ? ul(inputs.map((d) => li(deviceLabel(d))))
        : span('.settings-pane-blurb', 'No inputs yet — grant mic access or wait for enumerate.'),
    ]),
    fieldset([
      legend('Outputs'),
      outputs.length
        ? ul(outputs.map((d) => li(deviceLabel(d))))
        : span('.settings-pane-blurb', 'No outputs reported by this WebView.'),
    ]),
  ]);
};

const panes = {
  [SETTINGS_TAB_RECORDING]: recordingPane,
  [SETTINGS_TAB_MIDI]: midiPane,
  [SETTINGS_TAB_AUDIO]: audioPane,
  [SETTINGS_TAB_SESSION]: sessionPane,
  default: recordingPane,
};

export default (state) =>
  div('.settings-console', [
    header('.settings-console-header', [
      h2('Settings'),
      ul(
        '.settings-tabs',
        {
          props: { role: 'tablist', 'aria-label': 'Settings categories' },
        },
        SETTINGS_TABS.map(({ id, label: name }) =>
          li([
            button(
              '.settings-tab',
              {
                class: { active: state.settings?.tab === id },
                props: {
                  type: 'button',
                  role: 'tab',
                  'aria-selected': String(state.settings?.tab === id),
                  id: `settings-tab-${id}`,
                },
                on: { click: () => dispatch(setSettingsTab(id)) },
              },
              name,
            ),
          ]),
        ),
      ),
    ]),
    div(
      '.settings-pane-host',
      {
        props: {
          role: 'tabpanel',
          'aria-labelledby': `settings-tab-${state.settings?.tab}`,
        },
      },
      obj.switch(state.settings?.tab, panes)(state),
    ),
  ]);
