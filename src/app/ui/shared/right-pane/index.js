import { aside, ul, li, button, div } from 'iblokz-snabbdom-helpers';
import { dispatch } from 'iblokz-state';
import {
  RIGHT_PANE_DEBUG,
  resolveRightPaneTab,
  rightPaneTabs,
  setRightPaneTab,
} from '../../../state/right-pane';
import debugPane from './debug';

/**
 * Right track pane — Inspector, plus Debug in dev mode.
 * Same tab chrome as the left side pane.
 */
export default (state, { open, muted, empty, extraClass, settings } = {}) => {
  const tabs = rightPaneTabs();
  const tab = resolveRightPaneTab(state, tabs);
  const paneClass = extraClass ? `.settings.side-pane.${extraClass}` : '.settings.side-pane';

  return aside(
    paneClass,
    {
      class: {
        visible: open,
        muted,
        empty,
        'tab-debug': tab === RIGHT_PANE_DEBUG,
      },
      props: { 'aria-hidden': open ? 'false' : 'true' },
    },
    [
      ul(
        '.side-pane-tabs',
        {
          props: { role: 'tablist', 'aria-label': 'Inspector pane' },
        },
        tabs.map(({ id, label }) =>
          li([
            button(
              '.side-pane-tab',
              {
                class: { active: tab === id },
                props: {
                  type: 'button',
                  role: 'tab',
                  'aria-selected': String(tab === id),
                  id: `right-pane-tab-${id}`,
                },
                on: {
                  click: () => dispatch(setRightPaneTab(id)),
                },
              },
              label,
            ),
          ]),
        ),
      ),
      div(
        '.side-pane-body',
        {
          props: {
            role: 'tabpanel',
            'aria-labelledby': `right-pane-tab-${tab}`,
          },
        },
        tab === RIGHT_PANE_DEBUG ? [debugPane(state)] : (settings ?? []),
      ),
    ],
  );
};
