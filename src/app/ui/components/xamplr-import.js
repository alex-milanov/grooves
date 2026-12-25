import { div, h2, p, button } from 'iblokz-snabbdom-helpers';

const CHOICES = [
  { mode: 'kit', label: 'Just as a kit' },
  { mode: 'sequencer', label: 'Load onto sequencer' },
  { mode: 'loops', label: 'Populate the loop slots' },
];

/**
 * @param {object} state
 * @param {(mode: string) => void} onConfirm
 * @param {() => void} onCancel
 */
export default (state, onConfirm, onCancel) => {
  const dialog = state.ui?.xamplrImportDialog;
  if (!dialog) return null;

  const count = dialog.sampleCount ?? 0;
  const sampleLabel = count === 1 ? '1 sample' : `${count} samples`;

  const cancel = () => onCancel?.();

  return div(
    '.app-modal.xamplr-import-modal',
    {
      props: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'xamplr-import-title',
      },
      on: {
        click: cancel,
        keydown: (ev) => {
          if (ev.key === 'Escape') {
            ev.preventDefault();
            cancel();
          }
        },
      },
    },
    [
      div(
        '.app-modal-card',
        {
          on: { click: (ev) => ev.stopPropagation() },
        },
        [
          h2('#xamplr-import-title', 'Import xAmplR kit'),
          p(`${dialog.fileName} · ${sampleLabel}`),
          div(
            '.xamplr-import-choices',
            CHOICES.map((choice) =>
              button(
                '.app-modal-btn.primary',
                {
                  props: { type: 'button' },
                  on: { click: () => onConfirm?.(choice.mode) },
                },
                choice.label,
              ),
            ),
          ),
          div('.app-modal-actions', [
            button(
              '.app-modal-btn.secondary',
              { props: { type: 'button' }, on: { click: cancel } },
              'Cancel',
            ),
          ]),
        ],
      ),
    ],
  );
};
