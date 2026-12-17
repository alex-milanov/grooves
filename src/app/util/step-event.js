/** Drum step cell values: missing/false/0 = off, true | number(0–1) | details object = on. */

export const STEP_PROB_OPTIONS = [
  { id: 'always', label: 'Always' },
  { id: 'bar2', label: 'Every 2nd' },
  { id: 'bar3', label: 'Every 3rd' },
  { id: 'bar4', label: 'Every 4th' },
  { id: 'p75', label: '75%' },
  { id: 'p50', label: '50%' },
  { id: 'p33', label: '33%' },
  { id: 'p25', label: '25%' },
  { id: 'p15', label: '15%' },
  { id: 'p5', label: '5%' },
];

export const STEP_RATCHET_MAX = 4;

const clamp01 = (n) => Math.max(0, Math.min(1, Number(n) || 0));

/** MIDI 1–127 (or 0) → 0–1. */
export const midiVelocityToUnit = (midiVel) => {
  const n = Number(midiVel);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return clamp01(n / 127);
};

/** 0–1 → MIDI 1–127 (0 stays 0). */
export const unitVelocityToMidi = (unit) => {
  const v = clamp01(unit);
  if (v <= 0) return 0;
  return Math.max(1, Math.min(127, Math.round(v * 127)));
};

export const stepOn = (v) => {
  if (v == null || v === false) return false;
  if (typeof v === 'number') return v > 0;
  if (typeof v === 'object') return clamp01(v.vel ?? 1) > 0;
  return !!v;
};

/** Rich details object (ratchet/reverse/prob/…) — not plain `true` / velocity number. */
export const stepHasDetails = (v) => typeof v === 'object' && v != null && stepOn(v);

export const stepVel = (v) => {
  if (!stepOn(v)) return 0;
  if (typeof v === 'number') return clamp01(v);
  if (typeof v === 'object') return clamp01(v.vel ?? 1);
  return 1;
};

export const stepReverse = (v) => !!(typeof v === 'object' && v && v.reverse);

export const stepRatchet = (v) => {
  if (typeof v === 'object' && v && v.ratchet != null) {
    const n = Math.round(Number(v.ratchet));
    return Math.max(1, Math.min(STEP_RATCHET_MAX, Number.isFinite(n) ? n : 1));
  }
  return 1;
};

export const stepProb = (v) => {
  const id = typeof v === 'object' && v && v.prob != null ? String(v.prob) : 'always';
  return STEP_PROB_OPTIONS.some((o) => o.id === id) ? id : 'always';
};

/** How much of the step pad is filled (rest = blank) for the prob gradient. */
export const stepProbFill = (prob) => {
  switch (prob || 'always') {
    case 'bar2':
    case 'p50':
      return 0.5;
    case 'bar3':
    case 'p33':
      return 1 / 3;
    case 'bar4':
    case 'p25':
      return 0.25;
    case 'p75':
      return 0.75;
    case 'p15':
      return 0.15;
    case 'p5':
      return 0.05;
    default:
      return 1;
  }
};

/** Expand a cell into a full details view model. */
export const stepDetailsOf = (v) => ({
  vel: stepVel(v) || 1,
  reverse: stepReverse(v),
  ratchet: stepRatchet(v),
  prob: stepProb(v),
});

/**
 * Compact details back to storage: null (off), true, number, or sparse object.
 * vel 0 → off.
 */
export const compactStep = ({ vel = 1, reverse = false, ratchet = 1, prob = 'always' } = {}) => {
  const v = clamp01(vel);
  if (v <= 0) return null;
  const r = Math.max(1, Math.min(STEP_RATCHET_MAX, Math.round(Number(ratchet)) || 1));
  const p = STEP_PROB_OPTIONS.some((o) => o.id === prob) ? prob : 'always';
  const hasExtra = !!reverse || r > 1 || p !== 'always';
  if (!hasExtra) return v >= 1 ? true : v;
  const out = {};
  if (v < 1) out.vel = v;
  if (reverse) out.reverse = true;
  if (r > 1) out.ratchet = r;
  if (p !== 'always') out.prob = p;
  return Object.keys(out).length ? out : true;
};

/**
 * Probability gate. `bar2`/`bar3`/`bar4` use the playback **cycle** (not pattern
 * bar index) so a 1-bar loop still skips — play / skip / play …
 */
export const passesProb = (prob, cycle = 0) => {
  const id = prob || 'always';
  const c = Math.max(0, Number(cycle) || 0);
  if (id === 'always') return true;
  if (id === 'bar2') return c % 2 === 0;
  if (id === 'bar3') return c % 3 === 0;
  if (id === 'bar4') return c % 4 === 0;
  if (id === 'p75') return Math.random() < 0.75;
  if (id === 'p50') return Math.random() < 0.5;
  if (id === 'p33') return Math.random() < 1 / 3;
  if (id === 'p25') return Math.random() < 0.25;
  if (id === 'p15') return Math.random() < 0.15;
  if (id === 'p5') return Math.random() < 0.05;
  return true;
};

/** Value to persist in project JSON (omit offs). */
export const stepToDoc = (v) => {
  if (!stepOn(v)) return undefined;
  if (v === true) return true;
  if (typeof v === 'number') return clamp01(v);
  if (typeof v === 'object') {
    const c = compactStep(stepDetailsOf(v));
    return c == null ? undefined : c;
  }
  return true;
};

/** Accept legacy true / number / object from disk. */
export const stepFromDoc = (v) => {
  if (v == null || v === false) return undefined;
  if (v === true) return true;
  if (typeof v === 'number') return v > 0 ? clamp01(v) : undefined;
  if (typeof v === 'object') {
    const c = compactStep(stepDetailsOf(v));
    return c == null ? undefined : c;
  }
  return true;
};
