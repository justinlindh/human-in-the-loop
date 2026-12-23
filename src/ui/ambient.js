// Status news that leaves the toast stack under quietToasts. It becomes a cancelable window event the
// renderer can draw over the subject (a desk bubble or floating text). The renderer claims an event with
// preventDefault(); an unclaimed one comes back to the caller, which toasts it as before.
import { pnow } from './pclock.js';

// What a status toast's `topic` means for the world: the icon id and the short text a bubble carries.
const TOPICS = {
  progress: { icon: 'progress', kind: 'project', short: (e) => e.short ?? 'Making progress' },
  timeoff: { icon: 'vacation', kind: 'staff', short: (e) => e.short ?? 'Off for a bit' },
  back: { icon: 'vacation', kind: 'staff', short: (e) => e.short ?? 'Back!' },
  mood: { icon: 'tired', kind: 'staff', short: (e) => e.short ?? 'Running low' },
  trend: { icon: 'trend', kind: 'company', short: (e) => e.short ?? 'New trend' },
  blocked: { icon: 'shield', kind: 'company', short: (e) => e.short ?? 'Attack blocked' },
  reward: { icon: 'award', kind: 'staff', short: (e) => e.short ?? 'Nice work' },
  pet: { icon: 'pet', kind: 'company', short: (e) => e.short ?? 'New office pet' },
  rival: { icon: 'rival', kind: 'company', short: (e) => e.short ?? 'Rival news' },
  replyall: { icon: 'mail', kind: 'company', short: (e) => e.short ?? 'Reply-all storm' },
  shared: { icon: 'progress', kind: 'staff', short: (e) => e.short ?? 'Context shared' },
};
export const AMBIENT_TOPICS = Object.keys(TOPICS);
const MERGE_MS = 15000;
export const SHORT_MAX = 32;

const clip = (s) => (s.length > SHORT_MAX ? `${s.slice(0, SHORT_MAX - 1)}…` : s);

// The detail art receives for a toast event that carries a status topic, or null when it carries none.
export function ambientDetail(e) {
  const t = TOPICS[e?.topic];
  if (!t) return null;
  return { topic: e.topic, subjectId: e.subjectId ?? null, subjectKind: t.kind, text: clip(String(t.short(e))), icon: t.icon, tone: e.tone ?? 'info' };
}

export function createAmbient({ target = globalThis } = {}) {
  const last = new Map(); // `${topic}:${subject}` -> presentation time
  // Returns true when the news was handled (drawn, or merged into one just shown); false when the caller
  // should toast it instead.
  function send(e) { return sendDetail(ambientDetail(e)); }
  function sendDetail(detail) {
    if (!detail || typeof CustomEvent !== 'function' || !target?.dispatchEvent) return false;
    // An incident and its all-clear are different news about the same product.
    const key = `${detail.topic}:${detail.subjectId ?? ''}${detail.topic === 'incident' ? `:${detail.text}` : ''}`;
    const now = pnow();
    if (last.has(key) && now - last.get(key) < MERGE_MS) return true;
    const ev = new CustomEvent('hitl:ambient', { detail, cancelable: true });
    const unclaimed = target.dispatchEvent(ev);
    if (unclaimed) return false;
    last.set(key, now);
    if (last.size > 200) last.delete(last.keys().next().value);
    return true;
  }
  return { send, sendDetail };
}

// A product update shipping: "v3: 8.4" over the product's team, "v3: 6.6, was 7.8" when it scored lower than the
// version before, and warn when the score fell by more than half a point. The reason a score fell is too long for a
// bubble; the sim's toast and the launch card carry it.
export function shippedDetail(p, prevScore) {
  const lower = prevScore != null && p.score < prevScore;
  const was = lower ? `, was ${prevScore.toFixed(1)}` : '';
  return { topic: 'shipped', subjectId: p.id, subjectKind: 'product', text: clip(`v${p.version}: ${p.score.toFixed(1)}${was}`), icon: 'launch', tone: lower && prevScore - p.score > 0.5 ? 'warn' : 'good' };
}

// A card-less gag (`quietEvent`): a short caption and glyph per event, and a generic one for the rest.
// Icons are ids the renderer's ambient icon map draws. A trip event words itself by the choice applied:
// the first choice is always the skip.
const GAGS = {
  ping_pong: { text: 'Ping-pong!', icon: 'award' },
  printer_jam: { text: 'Printer jammed', icon: 'warn' },
  pet_mishap: { text: 'Cable chewed', icon: 'pet' },
  conference_expo: { text: 'Off to the expo', skipped: 'Skipped the expo', icon: 'vacation' },
  ai_summit: { text: 'AI summit trip', skipped: 'Skipped the summit', icon: 'vacation' },
  ai_summit_panel: { text: 'Off to the panel', skipped: 'Skipped the panel', icon: 'vacation' },
  ai_summit_hackathon: { text: 'Off to the hackathon', skipped: 'Skipped the hackathon', icon: 'vacation' },
  music_night_genre: { text: 'Music night!', icon: 'award' },
  incident_postmortem: { text: 'Postmortem filed', icon: 'check' },
  four_day_week_review: { text: 'Four-day week check-in', icon: 'check' },
  noc_bet: { text: 'People keep the NOC', icon: 'check' },
  agent_invoice: { text: 'Agent invoice paid', icon: 'warn' },
  floor_next_door: { text: 'Next door is empty', icon: 'check' },
  deals_open: { text: 'Companies for sale', icon: 'launch' },
};
export const GAG_IDS = Object.keys(GAGS);
export const GAG_ICONS = [...new Set([...Object.values(GAGS).map((g) => g.icon), 'check'])];
// An event with no caption of its own sends no bubble (null): the sim's Yak line already says what happened.
export function gagDetail(e, state) {
  const g = GAGS[e.eventId];
  if (!g) return null;
  const skipped = !!g.skipped && e.choice === 0;
  const text = skipped ? g.skipped : g.text;
  const icon = skipped ? 'check' : g.icon;
  const id = e.subjectId ?? null;
  const subjectKind = id == null ? 'company' : (state?.products ?? []).some((p) => p.id === id) ? 'product' : 'staff';
  return { topic: 'gag', subjectId: id, subjectKind, text, icon, tone: 'info' };
}

// Minor incidents (severity below 3, the SEV4 and SEV5 ones) and their all-clear go to the world instead of a toast.
export const MINOR_SEVERITY = 3;
export function incidentDetail(e) {
  if (!(e.severity < MINOR_SEVERITY)) return null;
  const common = { topic: 'incident', subjectId: e.productId ?? null, subjectKind: 'product' };
  if (e.type === 'incidentResolved') return { ...common, text: 'All clear', icon: 'check', tone: 'good' };
  if (e.caught) return { ...common, text: 'Caught early', icon: 'shield', tone: 'good' };
  return { ...common, text: `SEV${6 - e.severity}`, icon: 'warn', tone: 'bad' };
}

// Which sim events leave the toast stack for the world, in one place so the game and any other host (the
// studio sweep) route them the same way. Returns true when the event was handled (drawn, or merged into one
// just shown) and false when the caller should show it its usual way. Flags: quiet is the quietToasts
// switch (status toasts and minor incidents); oneLaunchCard routes a product update's "shipped" bubble;
// prevScore is the update's score before it shipped.
export function routeAmbient(ambient, e, state, { quiet = true, oneLaunchCard = false, prevScore } = {}) {
  switch (e?.type) {
    case 'toast': return quiet && !!e.topic && ambient.send(e);
    case 'quietEvent': return ambient.sendDetail(gagDetail(e, state));
    case 'incident': case 'incidentResolved': return quiet && ambient.sendDetail(incidentDetail(e));
    case 'launch': {
      const p = (state?.products ?? []).find((x) => x.id === e.productId);
      return !!p && p.version > 1 && oneLaunchCard && ambient.sendDetail(shippedDetail(p, prevScore));
    }
    default: return false;
  }
}
