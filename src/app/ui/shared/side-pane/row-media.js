/**
 * Shared wave + play control for side-pane sample rows (library / session / search).
 */

import { span, img, button, i } from 'iblokz-snabbdom-helpers';
import { isPreviewPlaying } from '../../../util/side-pane-preview';

export const waveNode = (src) =>
  src ? img('.wave', { props: { src, alt: '' } }) : span('.wave.placeholder');

export const playButton = (state, { key, disabled = false, onToggle, title = 'Preview' }) => {
  const playing = isPreviewPlaying(state, key);
  return button(
    '.pane-play',
    {
      class: { playing },
      props: {
        type: 'button',
        title: playing ? 'Stop preview' : title,
        'aria-label': playing ? 'Stop preview' : title,
        disabled: !!disabled || !key,
      },
      on: {
        click: (ev) => {
          ev.stopPropagation();
          onToggle?.();
        },
      },
    },
    [i(playing ? '.fa.fa-stop' : '.fa.fa-play')],
  );
};
