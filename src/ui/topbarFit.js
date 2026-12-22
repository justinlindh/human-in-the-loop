// The wide top bar never squeezes a tile below what it holds. When the tiles don't fit one row, the meters
// move to a row of their own; only the company tile may narrow (its name shortens).
import { PHONE_QUERY } from './media.js';

// The company tile's narrowest width in em before the row counts as full.
const COMPANY_MIN_EM = 11;
// Phones and narrow windows wrap the bar through the stylesheet alone.
const WRAPPED_BY_CSS = `(max-width: 880px), ${PHONE_QUERY}`;

export function overflows({ widths, companyWidth, companyMin, gap, available }) {
  const shown = widths.filter((w) => w > 0);
  const company = Math.min(companyWidth, companyMin);
  const items = shown.length + (company > 0 ? 1 : 0);
  // The spacer between the tiles and the speed bar is one more flex item, so one more gap.
  return shown.reduce((a, w) => a + w, company) + gap * items > available + 0.5;
}

export function fitTopbar(bar, company, chips) {
  if (typeof ResizeObserver !== 'function') return;
  let queued = false;
  const fit = () => {
    queued = false;
    const wide = !matchMedia(WRAPPED_BY_CSS).matches;
    bar.classList.toggle('wide', wide);
    if (!wide) return bar.classList.remove('stacked');
    const css = getComputedStyle(bar);
    bar.classList.toggle('stacked', overflows({
      widths: chips.map((c) => c.offsetWidth),
      companyWidth: company.offsetWidth,
      companyMin: COMPANY_MIN_EM * parseFloat(css.fontSize),
      gap: parseFloat(css.columnGap) || 0,
      available: bar.clientWidth,
    }));
  };
  // Run on the next frame: changing layout inside the observer callback would loop it.
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(fit); } };
  const watch = new ResizeObserver(later);
  for (const el of [bar, company, ...chips]) watch.observe(el);
}
