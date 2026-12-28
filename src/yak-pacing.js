import { B } from './sim/balance.js';

// This is also the Quieter Yak setting's definition of an important message.
// A bot post counts only when the sim flags it.
export const importantChat = (m) => m.important === true || m.channel === 'incidents' || m.channel === 'wins';

// How many of the player's own post ids are remembered for reply priority. The oldest fall out first,
// so a long game keeps a bounded set and replies to recent posts still jump the queue.
export const MAX_TRACKED_POST_IDS = 200;
const remember = (set, id) => {
  set.add(id);
  if (set.size > MAX_TRACKED_POST_IDS) set.delete(set.values().next().value);
};

export function createYakPacer() {
  // `free` is when the last message has been read; `quiet` when flavour may follow flavour.
  let now = 0, gameNow = 0, free = 0, quiet = 0, pending = [];
  const omitted = new Map();
  // Ids of posts shown at once (the player's own posts, reply prompts). Replies to them are answers
  // the player is waiting on, so they queue and expire like important posts.
  const answered = new Set();
  // Ids of the player's own posts (shown at once and not important): their replies go before other priority posts.
  const mine = new Set();
  // The conversation of each line shown from the queue, by line id: when it last showed a line.
  const begun = new Map();
  const pri = (e) => importantChat(e) || answered.has(e.replyTo);
  // An ordinary reply to a line the player has seen.
  const continues = (e) => !pri(e) && begun.has(e.replyTo);
  const omit = (e) => { if (e.id) omitted.set(e.id, now); };
  function reserve(e) {
    const words = String(e.text ?? '').trim().split(/\s+/).filter(Boolean).length;
    free = now + Math.max(B.yakMinGapSeconds, words * B.readSecondsPerWord + B.yakReadingGapSeconds);
    // Every flavour line costs B.attention.yakGap before the next conversation may start. A reply adds its
    // share to what the lines before it still owe, so finishing conversations means starting fewer.
    if (!pri(e)) quiet = (continues(e) ? Math.max(quiet, now) + (free - now) : now) + B.attention.yakGap;
  }
  function follow(e) {
    const thread = begun.get(e.replyTo) ?? {};
    thread.at = now;
    if (!e.id) return;
    begun.set(e.id, thread);
    if (begun.size > MAX_TRACKED_POST_IDS) begun.delete(begun.keys().next().value);
  }
  function prune(state) {
    const parents = new Set();
    const byId = new Map(pending.map(x => [x.e.id, x.e]));
    for (const { e } of pending) {
      if (!pri(e)) continue;
      let parent = e.replyTo;
      while (parent && !parents.has(parent)) {
        parents.add(parent);
        parent = byId.get(parent)?.replyTo;
      }
    }
    // A removed parent removes its ordinary replies too, so a thread never opens halfway through.
    for (let i = 0; i < pending.length;) {
      const x = pending[i];
      const ended = x.outage !== undefined && state
        && (!state.outage || x.outage !== (state.flags?.outageSeq ?? 0));
      // A rare line outlasts the gap a long conversation leaves, at any game speed.
      const stale = x.e.rare ? now - x.at > B.yakMemorySeconds
        : now - x.at > B.yakMaxWaitSeconds || gameNow - x.gameAt > B.yakMaxWaitGameSeconds;
      // Important posts outlive ordinary ones but still expire in game time, so a fast game can't back
      // them up for minutes. The incident alerts themselves (bot posts in #incidents) never expire, and
      // neither do the awards bot's lines, which can be the only place an award is said.
      const kept = (x.e.channel === 'incidents' && !x.e.fromId) || x.e.from === '@saasies';
      const staleImportant = !kept && gameNow - x.gameAt > B.yakImportantMaxWaitGameSeconds;
      // A begun conversation waits for its turn until it has gone cold; a reply still behind its first
      // line stays as long as that line does.
      const late = continues(x.e) ? now - begun.get(x.e.replyTo).at > B.yakMemorySeconds : stale && !byId.has(x.e.replyTo);
      const expired = pri(x.e) ? staleImportant : late || omitted.has(x.e.replyTo);
      if (ended || (!parents.has(x.e.id) && expired)) {
        omit(x.e); pending.splice(i, 1);
      } else i++;
    }
    for (const [id, at] of omitted) if (now - at > B.yakMemorySeconds) omitted.delete(id);
  }
  return {
    reset() { answered.clear(); mine.clear(); begun.clear(); now = 0; gameNow = 0; free = 0; quiet = 0; pending = []; omitted.clear(); },
    enqueue(events, { urgentIds = new Set(), state, gameTime = gameNow } = {}) {
      const urgent = [];
      for (const e of events) {
        if (e.type !== 'chat') continue;
        if (urgentIds.has(e.id)) {
          urgent.push(e); reserve(e);
          remember(answered, e.id);
          if (!importantChat(e)) remember(mine, e.id);
          continue;
        }
        // The limit is on conversations waiting to start: a reply goes wherever its first line goes.
        if (!pri(e) && !e.replyTo && !e.rare && pending.filter(x => !pri(x.e) && !x.e.replyTo).length >= B.yakPendingLimit) { omit(e); continue; }
        pending.push({ e, at: now, gameAt: gameTime, outage: state?.flags?.outageChat?.[e.id] });
      }
      return urgent;
    },
    step(dt, running, { gameTime = gameNow + (running ? dt : 0), state } = {}) {
      if (!running) return [];
      now += dt;
      gameNow = gameTime;
      prune(state);
      if (now < free || !pending.length) return [];
      let i = pending.findIndex(x => mine.has(x.e.replyTo));
      if (i < 0) i = pending.findIndex(x => pri(x.e));
      if (i < 0) i = pending.findIndex(x => continues(x.e));
      if (i < 0) {
        if (now < quiet) return [];
        // A rare conversation starts before the others that are waiting.
        i = Math.max(0, pending.findIndex(x => x.e.rare && !x.e.replyTo));
      }
      // A priority reply still follows its parent when both are waiting, and takes it along without
      // the quiet gap.
      const seen = new Set();
      while (pending[i].e.replyTo && !seen.has(i)) {
        seen.add(i);
        const parent = pending.findIndex(x => x.e.id === pending[i].e.replyTo);
        if (parent < 0) break;
        i = parent;
      }
      const [{ e }] = pending.splice(i, 1);
      reserve(e);
      follow(e);
      // A copy flagged priority when it only counts as important for answering an earlier post.
      return [pri(e) && !importantChat(e) ? { ...e, priority: true } : e];
    },
    get trackedIds() { return { answered: answered.size, mine: mine.size }; },
    get queued() { return pending.length; },
    get pending() { return pending.map((x) => x.e); },
  };
}
