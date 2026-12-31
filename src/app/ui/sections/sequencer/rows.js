import { div, button, i, input, label, span } from 'iblokz-snabbdom-helpers';
import { dispatch } from 'iblokz-state';
import { clearDelay, delay, hasDelay } from '../../../util/delay';
import {
  STEP_PROB_OPTIONS,
  STEP_RATCHET_MAX,
  stepDetailsOf,
  stepHasDetails,
  stepOn,
  stepRatchet,
  stepReverse,
  stepVel,
} from '../../../util/step-event';
import {
  clearStepDetails,
  closeStepDetails,
  measureStepValue,
  openStepDetails,
  patchStepDetails,
  setMeasureStep,
} from '../../../state/sequencer-measures';
import { drumsRowCount, getDrumsRows, rowSample } from '../../../state/drums';
import {
  armDeleteRow,
  clearDeleteArmedRow,
  removeRow,
  selectRow,
  setRowCount,
} from '../../../state/sequencer';
import dropdown, { caret } from '../../components/dropdown';
import { fileDropOn, isDropHover } from '../../../util/file-drop';
import { dropFilesOnDrumRow } from '../../../util/drop-assign';

const list = (length) => new Array(length).fill(0);

const screenSize = (state) => ({
  width: state.viewport?.screen?.width ?? 0,
  height: state.viewport?.screen?.height ?? 0,
});

/**
 * Phone-sized surface. Landscape width can exceed 900px, so use the short side
 * once the viewport has a real size.
 */
const isPhoneSurface = (state) => {
  const { width, height } = screenSize(state);
  if (width > 0 && height > 0) return Math.min(width, height) <= 600;
  return !!state.viewport?.mobile;
};

const isPhonePortrait = (state) => {
  if (!isPhoneSurface(state)) return false;
  const { width, height } = screenSize(state);
  if (width <= 0 || height <= 0) return true;
  return height >= width;
};

/** Portrait phones split a bar onto two step rows; other layouts keep one row. */
const stepColumns = (perBar, state) => {
  const n = Math.max(1, perBar);
  if (isPhonePortrait(state)) return Math.ceil(n / 2);
  return n;
};

const shorten = (name, max = 14) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

const drumsUi = (state) => state.ui?.drums ?? {};

const stepKey = (bar, row, step) => `seq-step-${bar}-${row}-${step}`;

const sameFocus = (focus, bar, row, step) =>
  focus && focus.bar === bar && focus.row === row && focus.step === step;

const stepCell = (state, bar, row, step, playhead) => {
  const cell = measureStepValue(state, bar, row, step);
  const on = stepOn(cell);
  const detailed = stepHasDetails(cell);
  const vel = stepVel(cell);
  const ratchet = stepRatchet(cell);
  const reverse = stepReverse(cell);
  const focus = drumsUi(state).stepDetails;
  const focused = sameFocus(focus, bar, row, step);
  const ref = stepKey(bar, row, step);

  return div('.step', {
    class: {
      active: on,
      playhead: playhead === step,
      focused,
      reverse,
      ratchet: on && ratchet > 1,
    },
    style: on
      ? {
          '--step-vel': String(vel || 1),
          '--step-ratchet': String(ratchet),
        }
      : {},
    props: { title: `${row},${bar}:${step}` },
    on: {
      pointerdown: (ev) => {
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        // Hold → open details (arms on if empty).
        delay(ref, () => dispatch(openStepDetails(bar, row, step)));
      },
      pointerup: () => {
        if (hasDelay(ref)) {
          if (!on) {
            // Empty → plain on.
            dispatch(setMeasureStep(bar, row, step, true));
          } else if (detailed) {
            // Has details object → toggle strip only.
            dispatch(focused ? closeStepDetails : openStepDetails(bar, row, step));
          } else {
            // Plain true/number → normal on/off; close strip if it was open.
            dispatch((s) => {
              let next = setMeasureStep(bar, row, step, null)(s);
              if (sameFocus(drumsUi(next).stepDetails, bar, row, step)) {
                next = closeStepDetails(next);
              }
              return next;
            });
          }
        }
        clearDelay(ref);
      },
      pointerleave: () => clearDelay(ref),
      pointercancel: () => clearDelay(ref),
      contextmenu: (ev) => ev.preventDefault(),
    },
  });
};

const stepDetailsStrip = (state, bar, row) => {
  const focus = drumsUi(state).stepDetails;
  const open = focus != null && focus.bar === bar && focus.row === row;
  const step = open ? focus.step : 0;
  const cell = open ? measureStepValue(state, bar, row, step) : null;
  const details = open ? stepDetailsOf(cell) : stepDetailsOf(true);
  const probLabel = STEP_PROB_OPTIONS.find((o) => o.id === details.prob)?.label ?? 'Always';
  const ratchetLabel = `×${details.ratchet}`;

  return div(
    '.step-details',
    {
      class: { open },
      props: { 'aria-hidden': open ? 'false' : 'true' },
    },
    open
      ? [
          label('.step-details-vel', [
            span('Vel'),
            input({
              props: {
                type: 'range',
                min: 0,
                max: 1,
                step: 0.01,
                value: details.vel,
                title: 'Velocity',
                'aria-label': 'Step velocity',
              },
              on: {
                input: (ev) => dispatch(patchStepDetails({ vel: Number(ev.target.value) })),
              },
            }),
          ]),
          button(
            '.step-details-reverse',
            {
              class: { active: details.reverse },
              props: {
                type: 'button',
                title: 'Reverse sample',
                'aria-pressed': String(details.reverse),
              },
              on: {
                click: () => dispatch(patchStepDetails({ reverse: !details.reverse })),
              },
            },
            [i('.fa.fa-undo')],
          ),
          dropdown('.step-details-ratchet', {
            handle: [ratchetLabel, caret()],
            items: list(STEP_RATCHET_MAX).map((_, i) => {
              const n = i + 1;
              return {
                label: `×${n}`,
                active: details.ratchet === n,
                onSelect: () => dispatch(patchStepDetails({ ratchet: n })),
              };
            }),
          }),
          dropdown('.step-details-prob', {
            handle: [probLabel, caret()],
            items: STEP_PROB_OPTIONS.map((o) => ({
              label: o.label,
              active: details.prob === o.id,
              onSelect: () => dispatch(patchStepDetails({ prob: o.id })),
            })),
          }),
          div('.step-details-actions', [
            button(
              '.step-details-clear',
              {
                props: {
                  type: 'button',
                  title: 'Clear step',
                  'aria-label': 'Clear step',
                },
                on: { click: () => dispatch(clearStepDetails) },
              },
              [i('.fa.fa-trash-o')],
            ),
            button(
              '.step-details-hide',
              {
                props: {
                  type: 'button',
                  title: 'Hide details',
                  'aria-label': 'Hide step details',
                },
                on: { click: () => dispatch(closeStepDetails) },
              },
              [i('.fa.fa-chevron-up')],
            ),
          ]),
        ]
      : [],
  );
};

const addRow = () =>
  dispatch((s) => {
    const n = drumsRowCount(s);
    return selectRow(n)(setRowCount(n + 1)(clearDeleteArmedRow(s)));
  });

/** One bar of local steps for the viewed measure + ghost “+” row. */
export default (state, { rows, bar, stepsPerBar: perBar, playhead, onRowClick, onRowDblClick }) => {
  const drumRows = getDrumsRows(state);
  const ui = drumsUi(state);
  const panels = ui.panels ?? {};
  const canDelete = rows > 1;
  const cols = stepColumns(perBar, state);
  const wrapSteps = cols < perBar;

  return div('.rows', [
    ...list(rows).map((_, row) => {
      const assignment = rowSample(drumRows[row]);
      const rowLabel = assignment?.sample
        ? shorten(assignment.sample)
        : (drumRows[row]?.name ?? `Row ${row}`);
      const isSelected = ui.selectedRow === row;
      const deleteArmed = ui.deleteArmedRow === row;

      return div('.row-stack', [
        div(
          '.row',
          {
            class: {
              'drop-hover': isDropHover(`drum-row-${row}`),
              'steps-wrapped': wrapSteps,
            },
            on: fileDropOn(`drum-row-${row}`, (files) => dropFilesOnDrumRow(row, files)),
          },
          [].concat(
            div('.row-select-wrap', [
              button(
                '.row-select',
                {
                  class: {
                    active: isSelected && !deleteArmed,
                    assigned: !!assignment,
                    'delete-armed': deleteArmed,
                    'panel-library': isSelected && !deleteArmed && panels.library,
                    'panel-settings': isSelected && !deleteArmed && panels.settings,
                  },
                  props: {
                    type: 'button',
                    title: isSelected
                      ? 'Click: deselect · Double-click: library · Hold: delete'
                      : 'Click: select · Double-click: library · Hold: delete',
                  },
                  on: {
                    pointerdown: (ev) => {
                      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
                      if (canDelete) {
                        delay(`seq-${row}`, () => dispatch(armDeleteRow(row)));
                      }
                      if (ui.deleteArmedRow != null && ui.deleteArmedRow !== row) {
                        dispatch(clearDeleteArmedRow);
                      }
                    },
                    pointerup: (ev) => {
                      if (hasDelay(`seq-${row}`) || !canDelete) onRowClick(row, ev);
                      clearDelay(`seq-${row}`);
                    },
                    pointerleave: () => clearDelay(`seq-${row}`),
                    pointercancel: () => clearDelay(`seq-${row}`),
                    dblclick: (ev) => {
                      dispatch(clearDeleteArmedRow);
                      onRowDblClick(row, ev);
                    },
                    contextmenu: (ev) => ev.preventDefault(),
                  },
                },
                rowLabel,
              ),
              deleteArmed
                ? button(
                    '.row-delete',
                    {
                      props: {
                        type: 'button',
                        title: `Delete row ${row + 1}`,
                        'aria-label': `Delete row ${row + 1}`,
                      },
                      on: {
                        pointerdown: (ev) => ev.stopPropagation(),
                        click: (ev) => {
                          ev.preventDefault();
                          ev.stopPropagation();
                          dispatch(removeRow(row));
                        },
                      },
                    },
                    [i('.fa.fa-trash-o')],
                  )
                : null,
            ]),
            div(
              '.row-steps',
              {
                class: { wrapped: wrapSteps },
                style: wrapSteps ? { gridTemplateColumns: `repeat(${cols}, auto)` } : {},
              },
              list(perBar).map((_, step) => stepCell(state, bar, row, step, playhead)),
            ),
          ),
        ),
        stepDetailsStrip(state, bar, row),
      ]);
    }),
    div(
      '.row.ghost-add',
      {
        class: { 'drop-hover': isDropHover('drum-ghost') },
        props: { title: 'Add row · Drop audio to add and assign' },
        on: fileDropOn('drum-ghost', (files) => dropFilesOnDrumRow(0, files, { ghost: true })),
      },
      [
        button(
          {
            props: {
              type: 'button',
              title: 'Add row',
              'aria-label': 'Add sequencer row',
            },
            on: {
              click: () => {
                dispatch(clearDeleteArmedRow);
                addRow();
              },
            },
          },
          '+',
        ),
      ],
    ),
  ]);
};
