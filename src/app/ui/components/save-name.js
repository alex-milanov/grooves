import { div, h2, p, button, label, input, span } from 'iblokz-snabbdom-helpers';
import { dispatch } from 'iblokz-state';
import {
  closeSaveDialog,
  patchSaveDialogBounce,
  patchSaveDialogName,
  setProjectName,
  setSaveDialogStep,
} from '../../state/project';
import { defaultProjectName } from '../../util/project/name';
import { hasNativeSaveFile } from '../../util/save-file-native';
import {
  BOUNCE_FORMATS,
  bounceDurationSeconds,
  bounceFormat,
  clampBounceMeasures,
  formatBounceDuration,
} from '../../util/bounce-length';

const FORMAT_EXT = {
  yaml: '.grooves.yml',
  zip: '.grooves.zip',
  midi: '.mid',
  dawproject: '.dawproject',
  multisample: '.multisample',
};

/**
 * @param {object} state
 * @param {(formatId: string, stateWithName: object, opts?: { action?: 'save'|'share' }) => void} onConfirm
 */
export default (state, onConfirm) => {
  const dialog = state.ui?.saveDialog;
  if (!dialog) return null;

  const draft = dialog.name ?? '';
  const formatId = dialog.formatId;
  const bounce = formatId === 'bounce';
  const bounceFmt = bounceFormat(dialog.bounceFormat);
  const measures = bounce ? clampBounceMeasures(dialog.measures, state) : 0;
  const extension = bounce ? `.${bounceFmt.ext}` : (FORMAT_EXT[formatId] ?? '');
  const filename = `${String(draft).trim() || defaultProjectName()}${extension}`;
  const destinationStep = dialog.step === 'destination';

  const cancel = () => dispatch(closeSaveDialog);

  const finish = (action) => {
    const name = String(draft).trim() || defaultProjectName();
    dispatch((s) => setProjectName(name)(closeSaveDialog(s)));
    onConfirm?.(formatId, { ...state, name }, { action });
  };

  const confirmName = () => {
    const name = String(draft).trim() || defaultProjectName();
    if (hasNativeSaveFile()) {
      dispatch((s) =>
        setSaveDialogStep('destination')(setProjectName(name)(patchSaveDialogName(name)(s))),
      );
      return;
    }
    finish('save');
  };

  const cardChildren = destinationStep
    ? [
        h2('#save-name-title', 'Save or share'),
        p(`${filename}`),
        div('.save-dest-choices', [
          button(
            '.app-modal-btn.primary',
            { props: { type: 'button' }, on: { click: () => finish('save') } },
            'Save to files',
          ),
          button(
            '.app-modal-btn.primary',
            { props: { type: 'button' }, on: { click: () => finish('share') } },
            'Share',
          ),
        ]),
        div('.app-modal-actions', [
          button(
            '.app-modal-btn.secondary',
            {
              props: { type: 'button' },
              on: { click: () => dispatch(setSaveDialogStep('name')) },
            },
            'Back',
          ),
          button(
            '.app-modal-btn.secondary',
            { props: { type: 'button' }, on: { click: cancel } },
            'Cancel',
          ),
        ]),
      ]
    : [].concat(
        [
          h2('#save-name-title', bounce ? 'Bounce' : 'Save as'),
          p(
            bounce
              ? `Mix drums and loops (${extension} is added automatically).`
              : extension
                ? `Name for the file (${extension} is added automatically).`
                : 'Name for the file (extension is added automatically).',
          ),
        ],
        bounce
          ? [
              div('.save-bounce-fields', [
                label('.save-name-field', [
                  span('.save-name-label', 'Measures'),
                  input({
                    props: {
                      type: 'number',
                      min: 1,
                      max: Math.max(64, measures),
                      step: 1,
                      value: measures,
                      'aria-label': 'Bounce measures',
                    },
                    on: {
                      input: (ev) => dispatch(patchSaveDialogBounce({ measures: ev.target.value })),
                    },
                  }),
                ]),
                p(
                  '.save-bounce-duration',
                  `Length: ${formatBounceDuration(bounceDurationSeconds(state, measures))}`,
                ),
                label('.save-name-field', [
                  span('.save-name-label', 'Format'),
                  div(
                    '.save-bounce-formats',
                    BOUNCE_FORMATS.map((format) =>
                      button(
                        '.app-modal-btn.secondary',
                        {
                          class: { active: bounceFmt.id === format.id },
                          props: {
                            type: 'button',
                            'aria-pressed': String(bounceFmt.id === format.id),
                          },
                          on: {
                            click: () =>
                              dispatch(patchSaveDialogBounce({ bounceFormat: format.id })),
                          },
                        },
                        format.label,
                      ),
                    ),
                  ),
                ]),
              ]),
            ]
          : [],
        [
          label('.save-name-field', [
            span('.save-name-label', 'Name'),
            input({
              props: {
                type: 'text',
                value: draft,
                autofocus: true,
                'aria-label': 'Project name',
              },
              hook: {
                insert: (vnode) => {
                  const el = vnode.elm;
                  if (!el || typeof el.focus !== 'function') return;
                  el.focus();
                  el.select?.();
                },
              },
              on: {
                input: (ev) => dispatch(patchSaveDialogName(ev.target.value)),
                keydown: (ev) => {
                  if (ev.key === 'Enter') {
                    ev.preventDefault();
                    confirmName();
                  }
                },
              },
            }),
          ]),
          div('.app-modal-actions', [
            button(
              '.app-modal-btn.secondary',
              { props: { type: 'button' }, on: { click: cancel } },
              'Cancel',
            ),
            button(
              '.app-modal-btn.primary',
              { props: { type: 'button' }, on: { click: confirmName } },
              hasNativeSaveFile() ? 'Next' : bounce ? 'Bounce' : 'Save',
            ),
          ]),
        ],
      );

  return div(
    '.app-modal.save-name-modal',
    {
      props: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'save-name-title',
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
        cardChildren,
      ),
    ],
  );
};
