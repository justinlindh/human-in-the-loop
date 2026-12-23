// The last thing that happened to a company, as one phrase for the title card ("launched Quillware").
// Read from the save's state; nothing is stored for it.
import { goalText } from '../sim/goals.js';
import { ERAS, GOAL, incidentLabel } from './v2content.js';

const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);

// The newest of its launches, era arrivals, goals and incidents; a quiet save gives its latest #wins line.
export function lastMoment(s) {
  const out = [];
  for (const p of s.products ?? []) {
    if (Number.isFinite(p.launchedWeek)) out.push({ week: p.launchedWeek, text: `launched ${p.name}` });
  }
  const eraAt = ERAS.findIndex((x) => x.id === s.era?.id);
  for (const [i, e] of ERAS.entries()) {
    const at = e.id === s.era?.id ? s.era.since : s.eraSchedule?.[e.id];
    if (i <= eraAt && Number.isFinite(at) && at > 0 && at <= s.week) out.push({ week: at, text: `a new era began, ${e.name}` });
  }
  for (const [id, g] of Object.entries(s.goals ?? {})) {
    if (g.done && Number.isFinite(g.week) && GOAL[id]) out.push({ week: g.week, text: `reached the goal "${goalText(s, GOAL[id]).name}"` });
  }
  for (const inc of s.incidentLog ?? []) {
    const prod = s.products?.find((p) => p.id === inc.productId);
    const what = `${lower(incidentLabel(s, inc.kind, 'Incident'))}${prod ? ` on ${prod.name}` : ''}`;
    out.push({ week: inc.week, text: inc.caught ? `caught in time: ${what}` : what });
  }
  out.sort((a, b) => b.week - a.week);
  if (out.length) return out[0].text;
  return [...(s.chatLog ?? [])].reverse().find((c) => c.type !== 'say' && c.channel === 'wins' && c.text)?.text ?? null;
}
