import { div, input, span } from 'iblokz-snabbdom-helpers';

const SETTLE_MS = 400;
const MAX_PART = 32;

/**
 * One edit session per mounted control.
 * The app header, sequencer, and strip preview can all show the same signature.
 */
const sessions = new Map();

const sessionOf = (id) => {
  let session = sessions.get(id);
  if (!session) {
    session = { draft: null, fields: { num: null, den: null } };
    sessions.set(id, session);
  }
  return session;
};

const clampPart = (n, fallback) => {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v) || v < 1) return fallback;
  return Math.min(MAX_PART, v);
};

const normalize = (value) => [clampPart(value?.[0], 4), clampPart(value?.[1], 4)];

const textOf = (part) => (part == null || part === '' ? '' : String(part));

/** Grow the field with the digits so 12/8 is not clipped by a one-digit width. */
const fitField = (fieldEl, text) => {
  let el = fieldEl;
  if (!el) return;
  const chars = Math.max(1, String(text ?? '').length);
  el.size = chars;
  el.style.width = `calc(${chars}ch + 0.15em)`;
};

const writeField = (session, which, text) => {
  let el = session.fields[which];
  if (!el) return;
  el.value = text;
  fitField(el, text);
};

const ensureDraft = (session, value) => {
  const [num, den] = normalize(value);
  if (!session.draft) {
    session.draft = {
      num: textOf(num),
      den: textOf(den),
      editing: false,
      arm: null,
      armTimer: null,
      emitTimer: null,
      onChange: null,
    };
  } else if (!session.draft.editing && !session.draft.arm && !session.draft.emitTimer) {
    session.draft.num = textOf(num);
    session.draft.den = textOf(den);
  }
  return session.draft;
};

const focusField = (session, which) => {
  const el = session.fields[which];
  if (!el || typeof el.focus !== 'function') return;
  el.focus();
  el.select?.();
};

const clearArm = (session) => {
  let draft = session.draft;
  if (!draft?.armTimer) return;
  clearTimeout(draft.armTimer);
  draft.armTimer = null;
  draft.arm = null;
};

const commitText = (session, which) => {
  let draft = session.draft;
  if (!draft) return;
  const n = clampPart(draft[which], 4);
  draft[which] = textOf(n);
  writeField(session, which, draft[which]);
};

const emitDraft = (session) => {
  if (!session.draft || session.draft.arm) return;
  const num = clampPart(session.draft.num, null);
  const den = clampPart(session.draft.den, null);
  if (num == null || den == null) return;
  session.draft.num = textOf(num);
  session.draft.den = textOf(den);
  session.draft.onChange?.([num, den]);
};

const scheduleEmit = (session) => {
  let draft = session.draft;
  if (!draft) return;
  clearTimeout(draft.emitTimer);
  draft.emitTimer = setTimeout(() => {
    if (!session.draft) return;
    session.draft.emitTimer = null;
    emitDraft(session);
  }, SETTLE_MS);
};

const finishArm = (session, which, advance = true) => {
  let draft = session.draft;
  if (!draft) return;
  clearTimeout(draft.armTimer);
  draft.arm = null;
  draft.armTimer = null;
  commitText(session, which);
  if (which === 'num' && advance) focusField(session, 'den');
  scheduleEmit(session);
};

/**
 * 2–9 commit immediately. 1 waits so 12/8 and 15/8 can be typed.
 * Denominator 3 also waits so 32 is reachable; 3/4 still lands after the pause.
 */
const armSecondDigit = (session, which, first) => {
  let draft = session.draft;
  draft[which] = String(first);
  writeField(session, which, draft[which]);
  draft.arm = { which, first };
  clearTimeout(draft.armTimer);
  draft.armTimer = setTimeout(() => finishArm(session, which), SETTLE_MS);
};

const shouldWait = (which, digit) => digit === 1 || (which === 'den' && digit === 3);

const applyDigit = (session, which, digit) => {
  let draft = session.draft;
  if (!draft) return;
  draft.editing = true;
  if (draft.arm && draft.arm.which !== which) finishArm(session, draft.arm.which);
  if (draft.arm?.which === which) {
    const first = draft.arm.first;
    clearTimeout(draft.armTimer);
    draft.armTimer = null;
    draft.arm = null;
    const next = clampPart(first * 10 + digit, digit);
    draft[which] = textOf(next);
    writeField(session, which, draft[which]);
    if (which === 'num') focusField(session, 'den');
    scheduleEmit(session);
    return;
  }
  if (digit === 0) return;
  if (shouldWait(which, digit)) {
    armSecondDigit(session, which, digit);
    return;
  }
  draft[which] = String(digit);
  writeField(session, which, draft[which]);
  if (which === 'num') focusField(session, 'den');
  scheduleEmit(session);
};

const applyPaste = (session, which, raw) => {
  let draft = session.draft;
  const text = String(raw ?? '');
  const pair = text.match(/(\d+)\s*\/\s*(\d+)/);
  if (pair) {
    clearArm(session);
    draft.editing = true;
    draft.num = textOf(clampPart(pair[1], 4));
    draft.den = textOf(clampPart(pair[2], 4));
    writeField(session, 'num', draft.num);
    writeField(session, 'den', draft.den);
    scheduleEmit(session);
    return;
  }
  const digits = text.replace(/\D/g, '');
  if (!digits) return;
  if (which === 'num' && digits.length >= 2 && digits[0] === '1') {
    clearArm(session);
    draft.editing = true;
    draft.num = textOf(clampPart(digits.slice(0, 2), 4));
    const rest = digits.slice(2);
    if (rest) draft.den = textOf(clampPart(rest, 4));
    writeField(session, 'num', draft.num);
    writeField(session, 'den', draft.den);
    focusField(session, 'den');
    scheduleEmit(session);
    return;
  }
  applyDigit(session, which, Number(digits[0]));
  if (digits.length > 1) applyDigit(session, which === 'num' ? 'den' : which, Number(digits[1]));
};

const onKeyDown = (session, which) => (ev) => {
  let draft = session.draft;
  if (ev.key >= '0' && ev.key <= '9') {
    ev.preventDefault();
    applyDigit(session, which, Number(ev.key));
    return;
  }
  if (ev.key === '/' || ev.key === 'Slash' || ev.key === 'Tab') {
    if (draft?.arm) finishArm(session, draft.arm.which, ev.key !== 'Tab');
    if (ev.key !== 'Tab') {
      ev.preventDefault();
      focusField(session, 'den');
    }
    return;
  }
  if (ev.key === 'Backspace') {
    ev.preventDefault();
    if (draft?.arm?.which === which) {
      clearArm(session);
      draft[which] = '';
      writeField(session, which, '');
      return;
    }
    if (which === 'den' && draft.den === '') {
      focusField(session, 'num');
      return;
    }
    draft[which] = '';
    writeField(session, which, '');
    return;
  }
  if (ev.key === 'ArrowLeft' && which === 'den') {
    ev.preventDefault();
    focusField(session, 'num');
  }
  if (ev.key === 'ArrowRight' && which === 'num') {
    ev.preventDefault();
    focusField(session, 'den');
  }
};

const onBlur = (session) => () => {
  setTimeout(() => {
    const active = document.activeElement;
    if (active === session.fields.num || active === session.fields.den) return;
    if (session.draft?.arm) finishArm(session, session.draft.arm.which, false);
    if (!session.draft) return;
    clearTimeout(session.draft.emitTimer);
    session.draft.emitTimer = null;
    emitDraft(session);
    session.draft.editing = false;
  }, 0);
};

const field = (session, which, shown) =>
  input({
    props: {
      type: 'text',
      inputmode: 'numeric',
      value: shown,
      'aria-label': which === 'num' ? 'Beats per bar' : 'Beat unit',
      size: Math.max(1, String(shown ?? '').length),
    },
    style: {
      width: `calc(${Math.max(1, String(shown ?? '').length)}ch + 0.15em)`,
    },
    hook: {
      insert: (vnode) => {
        session.fields[which] = vnode.elm;
        fitField(vnode.elm, shown);
      },
      update: (_, vnode) => {
        session.fields[which] = vnode.elm;
        fitField(vnode.elm, vnode.elm.value);
      },
      destroy: () => {
        session.fields[which] = null;
      },
    },
    on: {
      focus: () => {
        if (session.draft) session.draft.editing = true;
        session.fields[which]?.select?.();
      },
      blur: onBlur(session),
      keydown: onKeyDown(session, which),
      paste: (ev) => {
        ev.preventDefault();
        applyPaste(session, which, ev.clipboardData?.getData('text') ?? '');
      },
    },
  });

/**
 * Edit a time signature as one box with a fixed slash.
 * A leading 1 waits so 10–19 can be typed. After the top settles, the existing bottom is kept, so 9/8 plus 11 becomes 11/8.
 * @param {{ id?: string, value: [number, number], onChange: (next: [number, number]) => void }} props
 */
export default ({ id = 'time-signature', value, onChange }) => {
  const session = sessionOf(id);
  const current = ensureDraft(session, value);
  session.draft.onChange = onChange;
  return div('.time-signature', { props: { role: 'group', 'aria-label': 'Time signature' } }, [
    field(session, 'num', current.num),
    span('.time-signature-slash', '/'),
    field(session, 'den', current.den),
  ]);
};
