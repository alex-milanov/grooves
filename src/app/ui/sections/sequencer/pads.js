import { div, button, span } from 'iblokz-snabbdom-helpers';
import { getDrumsRows, rowSample } from '../../../state/drums';
import { runDrumHit } from '../../../services/drum-hit';
import { padKeyForRow } from '../../../services/keyboard';

const list = (length) => new Array(length).fill(0);

const shorten = (name, max = 12) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

/** One line through 5 pads; 6+ wraps at 4 columns so 6 is 4+2. */
export const padColumns = (count) => (count <= 5 ? Math.max(1, count) : 4);

const padLabel = (row, drumRow) => {
  const assignment = rowSample(drumRow);
  if (assignment?.sample) return shorten(assignment.sample.replace(/\.[^.]+$/, ''));
  return drumRow?.name ?? `Row ${row + 1}`;
};

/** Play-only pad bank; count follows sequencer rows. */
export default (state, { rows }) => {
  const drumRows = getDrumsRows(state);
  const cols = padColumns(rows);

  return div(
    '.drum-pads',
    {
      // Inline columns: Chrome 83 ignores custom properties inside `repeat()`.
      style: { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` },
    },
    list(rows).map((_, row) => {
      const drumRow = drumRows[row];
      const assignment = rowSample(drumRow);
      const label = padLabel(row, drumRow);
      const key = padKeyForRow(row);
      const keyHint = key ? ` (${key.toUpperCase()})` : '';

      return button(
        '.drum-pad',
        {
          class: {
            assigned: !!assignment,
            muted: !!drumRow?.muted,
          },
          props: {
            type: 'button',
            title: `${label}${keyHint}`,
            'aria-label': `Play ${label}${keyHint}`,
          },
          on: {
            pointerdown: (ev) => {
              if (ev.pointerType === 'mouse' && ev.button !== 0) return;
              ev.preventDefault();
              runDrumHit(state, row);
            },
            contextmenu: (ev) => ev.preventDefault(),
          },
        },
        [span('.drum-pad-label', label)],
      );
    }),
  );
};
