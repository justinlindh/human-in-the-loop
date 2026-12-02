import { registerSystem } from './registry.js';
import { emitChat } from './chat.js';
import { eraAtLeast } from './eras.js';
import { WEEKS_PER_YEAR } from './util.js';
import { PACKS, BASE_PACKS, INCIDENT_ROOM_LINES, RIVAL_TROPHY_LINES } from '../data/packs.js';

// The company's packs, fixed at founding. A state without them plays with the base packs.
export const activePacks = (state) => state.founding?.packs ?? BASE_PACKS;
export const packOn = (state, packId) => activePacks(state).includes(packId);

const EVENT_PACK = Object.fromEntries(PACKS.flatMap((p) => p.events.map((id) => [id, p.id])));
// False for an event whose pack this company was founded without.
export const packAllows = (state, eventId) => !EVENT_PACK[eventId] || packOn(state, EVENT_PACK[eventId]);

// Records a feat and tells ui, once a run. ui turns it into an unlock for later companies.
export function earnFeat(ctx, featId) {
  const feats = ctx.state.flags.feats ??= {};
  if (featId in feats) return false;
  feats[featId] = ctx.state.week;
  ctx.emit({ type: 'featEarned', featId });
  return true;
}

// The restore choice on a ransomware breach. With the breach's own outage still down, the feat waits for it to
// clear (outageRecovered); otherwise there was nothing to come back from and it counts now.
export function backupRestored(ctx) {
  const { state } = ctx;
  if (state.outage?.kind === 'ransomware') state.flags.backupRestoreSeq = state.flags.outageSeq;
  else earnFeat(ctx, 'restored_from_backup');
}

export function outageRecovered(ctx, outage) {
  const { state } = ctx;
  if (outage.kind === 'ransomware' && state.flags.backupRestoreSeq === state.flags.outageSeq) earnFeat(ctx, 'restored_from_backup');
  delete state.flags.backupRestoreSeq;
}

// Incident Room: the next unused war-room line as an outage starts.
export function warRoomLine(ctx) {
  const { state } = ctx;
  const said = state.flags.warRoomLines ?? 0;
  if (!packOn(state, 'incident_room') || said >= INCIDENT_ROOM_LINES.length) return;
  state.flags.warRoomLines = said + 1;
  const responder = state.staff.find((p) => state.outage?.responderIds?.includes(p.id));
  emitChat(ctx, { channel: 'incidents', person: responder ?? null, from: responder?.name ?? '@pagerbot', text: INCIDENT_ROOM_LINES[said] });
}

const OUTLASTED = new Set(['dead', 'acquired']);

// Feats that are a standing fact about the company, checked every week.
const STANDING = {
  outlasted_rival: (s) => OUTLASTED.has(s.rival?.status),
  boxed_to_dotcom: (s) => s.founding?.startEra === 'preinternet' && eraAtLeast(s, 'dotcom') && s.products.some((p) => p.boxed),
};

// A taken-over company starts with exactly the feats whose condition holds at hand-over, recorded or not, so
// none fires for free on the first tick; every other predecessor feat, and a restore still waiting on its
// outage, is forgotten. A company with no feats to keep and none recorded is left without the flag.
export function handOverFeats(state) {
  const kept = Object.fromEntries(Object.entries(STANDING).filter(([, holds]) => holds(state)).map(([id]) => [id, state.flags.feats?.[id] ?? state.week]));
  if (state.flags.feats || Object.keys(kept).length) state.flags.feats = kept;
  delete state.flags.backupRestoreSeq;
}

export function featsSystem(ctx) {
  const { state } = ctx;
  if (STANDING.outlasted_rival(state)) state.flags.rivalOutlastedWeek ??= state.week;
  for (const [id, holds] of Object.entries(STANDING)) if (holds(state)) earnFeat(ctx, id);
  // Rival Trophies: a line on each of the first anniversaries of outlasting the rival.
  const since = state.flags.rivalOutlastedWeek;
  const said = state.flags.trophyLines ?? 0;
  if (since !== undefined && packOn(state, 'rival_trophies') && said < RIVAL_TROPHY_LINES.length && state.week >= since + WEEKS_PER_YEAR * (said + 1)) {
    state.flags.trophyLines = said + 1;
    const founder = state.staff.find((p) => p.founder);
    emitChat(ctx, { channel: 'random', person: founder ?? null, from: founder?.name ?? '@officebot', text: RIVAL_TROPHY_LINES[said].replaceAll('{rival}', state.rival.name) });
  }
}

registerSystem('feats', featsSystem, 94);
