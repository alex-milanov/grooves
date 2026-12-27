import { applyProjectDocument } from '../util/project/document';
import { defaultProjectName } from '../util/project/name';

/** Apply a parsed grooves-project document to state. */
export const loadProject = (doc) => applyProjectDocument(doc);

export const setProjectName = (name) => (state) => ({
  ...state,
  name: name == null ? null : String(name),
});

export const openSaveDialog = (formatId) => (state) => {
  const existing = state.name != null ? String(state.name).trim() : '';
  return {
    ...state,
    ui: {
      ...state.ui,
      saveDialog: {
        formatId,
        name: existing || defaultProjectName(),
        step: 'name',
      },
    },
  };
};

export const patchSaveDialogName = (name) => (state) => {
  if (!state.ui?.saveDialog) return state;
  return {
    ...state,
    ui: {
      ...state.ui,
      saveDialog: { ...state.ui.saveDialog, name },
    },
  };
};

export const setSaveDialogStep = (step) => (state) => {
  if (!state.ui?.saveDialog) return state;
  return {
    ...state,
    ui: {
      ...state.ui,
      saveDialog: { ...state.ui.saveDialog, step },
    },
  };
};

export const closeSaveDialog = (state) => {
  if (state.ui?.saveDialog == null) return state;
  return {
    ...state,
    ui: { ...state.ui, saveDialog: null },
  };
};

export const openXamplrImportDialog =
  ({ fileName, sampleCount }) =>
  (state) => ({
    ...state,
    ui: {
      ...state.ui,
      xamplrImportDialog: {
        fileName: fileName || 'xAmplR-samples.zip',
        sampleCount: sampleCount ?? 0,
      },
    },
  });

export const closeXamplrImportDialog = (state) => {
  if (state.ui?.xamplrImportDialog == null) return state;
  return {
    ...state,
    ui: { ...state.ui, xamplrImportDialog: null },
  };
};

export { applyProjectDocument, defaultProjectName };
