/** Phone portrait / landscape layout helpers for sequencer steps and loop slots. */

const screenSize = (state) => ({
  width: state.viewport?.screen?.width ?? 0,
  height: state.viewport?.screen?.height ?? 0,
});

/**
 * Phone-sized surface. Landscape width can exceed 900px, so use the short side
 * once the viewport has a real size.
 */
export const isPhoneSurface = (state) => {
  const { width, height } = screenSize(state);
  if (width > 0 && height > 0) return Math.min(width, height) <= 600;
  return !!state.viewport?.mobile;
};

export const isPhonePortrait = (state) => {
  if (!isPhoneSurface(state)) return false;
  const { width, height } = screenSize(state);
  if (width <= 0 || height <= 0) return true;
  return height >= width;
};

export const isPhoneLandscape = (state) => {
  if (!isPhoneSurface(state)) return false;
  const { width, height } = screenSize(state);
  return width > height;
};

/** Portrait: fill up to 3 per row; keep 2 when that uses the same row count. */
const portraitSlotColumns = (n) => {
  if (n <= 3) return n;
  const rowsIf2 = Math.ceil(n / 2);
  const rowsIf3 = Math.ceil(n / 3);
  return rowsIf3 < rowsIf2 ? 3 : 2;
};

/**
 * Loop slot columns. Portrait fills 2 per row, max 3. Landscape: 4–5 stay on
 * one row; 6+ use two rows with at most 5 per row.
 */
export const loopSlotColumns = (count, state) => {
  const n = Math.max(1, count);
  if (isPhonePortrait(state)) return portraitSlotColumns(n);
  if (isPhoneLandscape(state)) {
    if (n <= 5) return n;
    return Math.min(5, Math.ceil(n / 2));
  }
  return n;
};

/** Portrait phones split a bar onto two step rows; other layouts keep one row. */
export const stepColumns = (perBar, state) => {
  const n = Math.max(1, perBar);
  if (isPhonePortrait(state)) return Math.ceil(n / 2);
  return n;
};
