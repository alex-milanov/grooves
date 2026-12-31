/** Right track pane tabs (inspector slide-in). Debug is developer-only. */

import { isDevMode } from '../util/dev-mode';

export const RIGHT_PANE_INSPECTOR = 'inspector';
export const RIGHT_PANE_DEBUG = 'debug';

export const RIGHT_PANE_TABS = [
  { id: RIGHT_PANE_INSPECTOR, label: 'Inspector' },
  { id: RIGHT_PANE_DEBUG, label: 'Debug' },
];

/** Visible tabs — Debug only while this session is in dev mode. */
export const rightPaneTabs = () =>
  RIGHT_PANE_TABS.filter((tab) => tab.id !== RIGHT_PANE_DEBUG || isDevMode());

export const initialRightPane = () => ({
  tab: RIGHT_PANE_INSPECTOR,
});

export const resolveRightPaneTab = (state, tabs = rightPaneTabs()) => {
  const tab = state.ui?.rightPane?.tab ?? RIGHT_PANE_INSPECTOR;
  return tabs.some((t) => t.id === tab) ? tab : RIGHT_PANE_INSPECTOR;
};

export const setRightPaneTab = (tab) => (state) => {
  const tabs = rightPaneTabs();
  const id = tabs.some((t) => t.id === tab) ? tab : RIGHT_PANE_INSPECTOR;
  return {
    ...state,
    ui: {
      ...state.ui,
      rightPane: {
        ...(state.ui?.rightPane ?? initialRightPane()),
        tab: id,
      },
    },
  };
};
