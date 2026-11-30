// A seeded game can end before the week a tool is asked to stage. Every tool that stages one (pose.mjs
// --scene, scene.mjs, dump.mjs) refuses such a week with exit 2, naming both weeks, unless
// --accept-last-week takes the week the game ended at, which still warns.

// --week's value as a number: null when not given, and an Error for anything but a whole number.
export function parseWeek(tool, raw) {
  if (raw === null) return null;
  if (!/^\d+$/.test(String(raw))) throw new Error(`${tool}: --week wants a whole number (got ${raw === undefined || raw === true ? 'nothing' : raw})`);
  return Number(raw);
}

// What the staging code is given: the week asked of a seeded game, or null when no seeded game is staged to a
// week (a mock, or a snapshot that is loaded instead).
export const weekGate = ({ seed, week, loaded = false, accept = false }) => (seed == null || week == null || loaded ? null : { seed, week, accept });

// `short` is { week, over } of a game staged before the gate's week, as the staging code reports it. Says so on
// stderr and returns the message, with `refused` true when the tool must stop with exit 2.
export function reportShort(tool, gate, short) {
  const ended = `seed ${gate.seed} ends at week ${short.week}${short.over ? ` (${short.over})` : ''}, before week ${gate.week}`;
  const message = gate.accept ? `${tool}: warning: ${ended}: staging week ${short.week} (--accept-last-week)` : `${tool}: ${ended}; --accept-last-week stages week ${short.week} instead`;
  console.error(message);
  return { refused: !gate.accept, message };
}
