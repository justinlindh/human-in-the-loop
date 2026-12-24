// The temporary effects a decision leaves behind, in the player's words.
import { MODIFIER_KEYS } from '../data/modifiers.js';
import { EVENTS } from '../data/events.js';
import { effectBlurb } from './effectInfo.js';

export const isGood = (m) => {
  const k = MODIFIER_KEYS[m.key];
  if (k) return (m.value > 0) === (k.goodWhen === 'up');
  return m.value > 0;
};

export function keyLabel(k) {
  return MODIFIER_KEYS[k]?.label ?? String(k).replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

export function fmtValue(m) {
  const pct = (MODIFIER_KEYS[m.key]?.format ?? (Math.abs(m.value) < 1 ? 'pct' : 'flat')) === 'pct';
  const sign = m.value > 0 ? '+' : '';
  return pct ? `${sign}${Math.round(m.value * 100)}%` : `${sign}${Math.round(m.value * 10) / 10}/wk`;
}

// An event's title with the placeholders state can answer filled in (company, rival); null when one is still
// open, so a row never shows "{incumbent}" and shows its own name alone.
export function sourceTitle(s, id) {
  const raw = EVENTS[id]?.title;
  if (!raw) return null;
  const title = raw
    .replaceAll('{company}', s.companyName ?? '')
    .replaceAll('{rivalFounder}', s.rival?.founderName ?? '{rivalFounder}')
    .replaceAll('{rival}', s.rival?.name ?? '{rival}');
  return /[{}]/.test(title) ? null : title;
}

// Modifiers sharing a label and end week (one decision's effects) show as one row.
export function groupEffects(s, most = 4) {
  const out = new Map();
  for (const m of s.modifiers ?? []) {
    if (!(m.untilWeek > s.week)) continue;
    const k = `${m.label}|${m.untilWeek}|${m.source ?? ''}`;
    if (!out.has(k)) out.set(k, { label: m.label, untilWeek: m.untilWeek, from: sourceTitle(s, m.source), parts: [] });
    out.get(k).parts.push(m);
  }
  return [...out.values()].slice(0, most);
}

// One part of an effect in the player's words: what it changes, by how much, and what that is.
export const effectLine = (m) => ({ text: `${keyLabel(m.key)} ${fmtValue(m)}`, good: isGood(m), blurb: effectBlurb(m.key) });
