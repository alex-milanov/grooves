/** Chrome 83 ignores flex gap; restore spacing with margins on those browsers. */

function supportsFlexGap() {
  if (typeof document === 'undefined') return true;
  const probe = document.createElement('div');
  probe.style.cssText =
    'display:flex;flex-direction:column;gap:10px;position:absolute;visibility:hidden;pointer-events:none';
  const first = document.createElement('div');
  const second = document.createElement('div');
  first.style.cssText = 'width:10px;height:10px';
  second.style.cssText = 'width:10px;height:10px';
  probe.append(first, second);
  document.documentElement.appendChild(probe);
  const supported = probe.scrollHeight === 30;
  probe.remove();
  return supported;
}

function gapPx(value) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function applyFlexGapFallback(root = document) {
  const nodes = root.querySelectorAll ? root.querySelectorAll('*') : [];
  for (const el of nodes) {
    const style = getComputedStyle(el);
    if (!style.display.includes('flex')) continue;

    const rowGap = gapPx(style.rowGap);
    const columnGap = gapPx(style.columnGap);
    if (!rowGap && !columnGap) continue;

    const wrap = style.flexWrap !== 'nowrap';
    const column = style.flexDirection.indexOf('column') === 0;
    const children = Array.from(el.children);

    children.forEach((child, index) => {
      if (wrap) {
        child.style.marginRight = `${columnGap}px`;
        child.style.marginBottom = `${rowGap}px`;
        return;
      }
      if (column) {
        if (index > 0) child.style.marginTop = `${rowGap}px`;
        return;
      }
      if (index > 0) child.style.marginLeft = `${columnGap}px`;
    });
  }
}

export default function startCssCompat() {
  if (typeof document === 'undefined' || supportsFlexGap()) return;

  document.documentElement.classList.add('no-flex-gap');

  const apply = () => applyFlexGapFallback(document);
  apply();

  const observer = new MutationObserver(apply);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}
