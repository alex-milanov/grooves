import { div, span, input, button } from 'iblokz-snabbdom-helpers';

/** Placeholder — assistant / chat product shape TBD. */
export default () =>
  div('.side-pane-chat', [
    span(
      '.side-pane-hint',
      'Chat with an assistant about grooves, samples, and session ideas — coming soon.',
    ),
    div('.side-pane-chat-composer', [
      input({
        props: {
          type: 'text',
          placeholder: 'Ask something…',
          disabled: true,
          'aria-label': 'Chat message',
        },
      }),
      button({ props: { type: 'button', disabled: true } }, 'Send'),
    ]),
  ]);
