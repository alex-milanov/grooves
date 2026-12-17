import { div, button, i } from 'iblokz-snabbdom-helpers';
import { dispatch } from 'iblokz-state';
import { clearDelay, delay, hasDelay } from '../../../util/delay';
import { measureStepOn, toggleMeasureStep } from '../../../state/sequencer-measures';
import { drumsRowCount, getDrumsRows, rowSample } from '../../../state/drums';
import {
  armDeleteRow,
  clearDeleteArmedRow,
  removeRow,
  selectRow,
  setRowCount,
} from '../../../state/sequencer';

const list = (length) => new Array(length).fill(0);

const shorten = (name, max = 14) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

const drumsUi = (state) => state.ui?.drums ?? {};

const stepCell = (state, bar, row, step, playhead) =>
  div('.step', {
    class: {
      active: measureStepOn(state, bar, row, step),
      playhead: playhead === step,
    },
    props: { title: `${row},${bar}:${step}` },
    on: {
      click: () => dispatch(toggleMeasureStep(bar, row, step)),
    },
  });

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

  return div('.rows', [
    ...list(rows).map((_, row) => {
      const assignment = rowSample(drumRows[row]);
      const rowLabel = assignment?.sample
        ? shorten(assignment.sample)
        : drumRows[row]?.name ?? `Row ${row}`;
      const isSelected = ui.selectedRow === row;
      const deleteArmed = ui.deleteArmedRow === row;

      return div(
        '.row',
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
          list(perBar).map((_, step) => stepCell(state, bar, row, step, playhead)),
        ),
      );
    }),
    div('.row.ghost-add', [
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
    ]),
  ]);
};
