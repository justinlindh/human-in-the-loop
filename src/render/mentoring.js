// When a mentor is seen standing at their junior's desk. Mentoring runs beside the mentor's own job
// (`menteeId`), so they work at their own place and come over for a visit now and then. A mentor
// whose whole job it is (an assignment of type 'mentor') stands there all the time.

// Seconds of play. A stay counts from when they get there, since the way across a large office takes
// longer than a game week at speed; one they can't reach is given up.
export const VISIT = { gap: 60, stay: 14, giveUp: 45 };

// Jobs whose people stand or sit somewhere other than their own desk.
const OFF_DESK = new Set(['hardProblem', 'oversight', 'security', 'sabbatical']);
const inOffice = (p) => p.mood !== 'away' && !p.remote && p.assignment?.type !== 'sabbatical';

// The junior this person could be standing with, or null. `alert`: the security crew is up on its feet.
export function juniorOf(mentor, staff, alert = false) {
  const job = mentor.assignment ?? {};
  const find = (id) => staff.find((p) => p.id === id);
  if (job.type === 'mentor' && job.targetId) {
    const junior = find(job.targetId);
    return junior && junior.mood !== 'away' ? junior : null;
  }
  if (!mentor.menteeId || !inOffice(mentor) || mentor.mood === 'burnout') return null;
  if (job.type === 'security' && alert) return null;
  const junior = find(mentor.menteeId);
  return junior && inOffice(junior) && !OFF_DESK.has(junior.assignment?.type) ? junior : null;
}

export function createVisits() {
  const byMentor = new Map();   // mentor id -> { next } between visits, { from, there } during one
  // The first visit is somewhere in the first gap, by id, so the pairs in an office take turns.
  const first = (id) => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return ((h * 0.618) % 1) * VISIT.gap; };
  return {
    // The junior to stand with at time `now`, or null. A visit that is due waits until `free(mentor, junior)`.
    with(mentor, staff, now, alert, free = () => true) {
      const junior = juniorOf(mentor, staff, alert);
      if (junior && mentor.assignment?.type === 'mentor') return junior;
      let v = byMentor.get(mentor.id);
      if (!mentor.menteeId) { byMentor.delete(mentor.id); return null; }
      if (!v) byMentor.set(mentor.id, v = { next: now + first(mentor.id) });
      if (v.from === undefined) {
        if (!junior || now < v.next || !free(mentor, junior)) return null;
        v.from = now;
        v.junior = junior.id;
      }
      if (!junior || now >= (v.there === undefined ? v.from + VISIT.giveUp : v.there + VISIT.stay)) {
        byMentor.set(mentor.id, { next: now + VISIT.gap });
        return null;
      }
      return junior;
    },
    // They have reached the junior's desk.
    arrived(id, now) { const v = byMentor.get(id); if (v?.from !== undefined) v.there ??= now; },
    // Either of a pair whose visit is on (or on its way): neither goes off for a break meanwhile.
    meeting(id, now) {
      for (const [mentor, v] of byMentor) if (v.from !== undefined && (mentor === id || v.junior === id) && now < v.from + VISIT.giveUp + VISIT.stay) return true;
      return false;
    },
    clear() { byMentor.clear(); },
  };
}
