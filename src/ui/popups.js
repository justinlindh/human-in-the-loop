import { pAfter, pClear, pnow } from './pclock.js';
import { h, fmtMoney } from './dom.js';
import { CHANNEL } from './content.js';
import { campaignCost } from '../sim/marketing.js';
import { EVENTS } from '../data/events.js';
import { icon } from './icons.js';
import { moreBelow } from './moreBelow.js';
import { pressOutlet } from './press.js';
import { releaseBlock } from './releaseStats.js';
import { portrait, portraitLive, roleChip, companyHead } from './widgets.js';
import { resolutionBlock, backUpTitle, recoveryText } from './incident.js';
import { B } from '../sim/balance.js';
import { letterView } from './letterView.js';
import { hasOpenChoice } from './mail.js';
import { interviewBlock } from './interviewCard.js';
import { orderRow, masterLine } from './panels/boxedOrder.js';
import { pressesControl, tabWithin } from './switch.js';
import { awaitingFirstOrder } from '../sim/boxed.js';
import { freeOf } from './releaseCrew.js';
import { openStartWork } from './panels/startWork.js';
import { isAvailable } from './panels/common.js';
import { fitCard, audienceOn, verdictLine, campaignLine, campaignNow, BIG_CAMPAIGNS } from './audience.js';

const LEADERSHIP_IDS = new Set(['ceo_replace_support', 'four_day_week', 'ai_first_mandate', 'rebrand', 'pivot_pitch', 'open_plan_office',
  'hackathon_week', 'founder_burnout', 'ceo_support_fallout', 'four_day_week_review', 'ai_first_review']);
const DELAYED = /later|week/i;

const isLeadership = (d) => EVENTS[d.eventId]?.kind === 'leadership' || LEADERSHIP_IDS.has(d.eventId);

// A new product's card comes after at least this much running play since the last one
// closed; launches in between wait and join the next card.
// The sim's `B.attention.launchGap` at 1x and `launchGapFast` above it, in seconds.
export const LAUNCH_GAP_MS = 90000;
export const LAUNCH_GAP_FAST_MS = 150000;
export const PRESS_GUARD_MS = 700; // a card that opened by itself takes no press for this long
export const launchGapMs = (fast) => (B.attention?.[fast ? 'launchGapFast' : 'launchGap'] ?? (fast ? LAUNCH_GAP_FAST_MS : LAUNCH_GAP_MS) / 1000) * 1000;

// True for the sim's "<name> launched!" toast when a launch card already tells that news.
export const launchToastCarded = (names, text) => names.some((n) => String(text).startsWith(`${n} launched!`));

// Modal layer for decisions and launch results. While a modal is open,
// toasts dock in its strip so a refused choice's reason shows right under the choices.
// elsewhere(decision): true when another screen draws that decision, so this one only holds its place and keys.
// decisionKey(e): that screen's own use of a key, true when it took it.
export function createPopups({ layer, ctx, toasts, restoreDock, resolutionFor = () => null, elsewhere = () => false, decisionKey = () => false }) {
  const queue = []; // launch results waiting for the screen
  const scened = new Set(); // waiting products whose launch scene has ended
  const missed = new Set(); // launches that never got their card in time, kept as notes
  // The renderer announces a launch scene's start and end: { active, productId }. It ends once, played out or not.
  addEventListener('hitl:launchScene', (e) => { const { active, productId } = e.detail ?? {}; if (active === false && queue.includes(productId)) scened.add(productId); });
  // Pressing the office's launch sign asks for that launch's full card: { productId }.
  addEventListener('hitl:launchSign', (e) => {
    const id = e.detail?.productId;
    // A card that has been read takes its note with it.
    if (openLaunch(id) && ctx.getState()?.products.find((p) => p.id === id)?.launchNote) ctx.act({ type: 'dismissLaunchNote', productId: id });
  });
  let playSinceCard = Infinity; // ms of running play since the last launch card closed, for the gap between cards
  let cardClosedAt = -Infinity; // the attention clock's play seconds when the last launch card closed
  let lastT = pnow();
  let launch = null; // { productId, prevSpeed, timers }
  let resumeSpeed = null; // speed to restore after a launch popup that a decision interrupted
  let letter = null; // { mailId, prevSpeed, answer, options }: a presented letter on screen
  let pendingLetter = null; // a presented letter waiting for a decision or launch card to clear
  // Above the big Yak overlay, so a card raised while Yak is open can be answered.
  const backdrop = h('div.modal-back.popup-back');
  backdrop.style.display = 'none';
  layer.append(backdrop);

  let shown = null; // the pendingDecision object on screen
  let shownRes = null; // the incident resolution heading it, when it is a postmortem

  // What the launch popup's shortcuts need and the launch event doesn't carry, seen each week:
  // who worked on each project (and what it became), and the channel last promoting each product.
  const MEMORY = 40;
  const crews = new Map();    // projectId -> { name, productId, team: [staffId] }
  const lastChannel = new Map(); // 'p:<productId>' | 'j:<projectId>' -> channel id
  let seenWeek = null;
  function remember(s) {
    if (s.week === seenWeek) return;
    seenWeek = s.week;
    for (const j of s.projects ?? []) {
      if (!['new', 'update'].includes(j.kind)) continue;
      const team = s.staff.filter((p) => p.assignment?.type === 'project' && p.assignment.targetId === j.id).map((p) => p.id);
      crews.delete(j.id);
      crews.set(j.id, { name: j.name, productId: j.productId ?? null, team });
    }
    for (const c of s.campaigns ?? []) {
      if (!c.channel) continue; // a launch's own campaign, which nobody buys again
      const key = c.productId ? `p:${c.productId}` : `j:${c.projectId}`;
      lastChannel.delete(key);
      lastChannel.set(key, c.channel);
    }
    while (crews.size > MEMORY) crews.delete(crews.keys().next().value);
    while (lastChannel.size > MEMORY) lastChannel.delete(lastChannel.keys().next().value);
  }
  // The project that just shipped this product: an update names it, a new product shares its name.
  function crewFor(s, p) {
    let hit = null;
    for (const [id, c] of crews) if (!(s.projects ?? []).some((j) => j.id === id) && (c.productId === p.id || (!c.productId && c.name === p.name))) hit = [id, c];
    return hit;
  }

  // Who of a release's crew a new product could have now.
  function crewNow(p) {
    const s = ctx.getState();
    return freeOf(s, s.flags?.releaseCrew?.[p.id] ?? crewFor(s, p)?.[1].team).map((x) => x.id);
  }

  // The usual next move: another product, by the people who just shipped this one. The team is read on each
  // use, since the card outlives its own buttons. `named` says whose team, on a card with several launches.
  function newProduct(p, { named = false } = {}) {
    const team = () => crewNow(p);
    const label = h('span');
    const btn = h(`button.btn.lnew${named ? '' : '.go'}`, { onclick: () => { const ids = team(); closeLaunch(); ctx.open('build', { view: 'new', team: ids }); } },
      icon('new', { size: 14 }), ' ', label);
    const relabel = () => { label.textContent = !team().length ? 'New product' : named ? `New product with the ${p.name} team` : 'New product with the same team'; };
    relabel();
    return { btn, relabel };
  }

  // The "Who works on it" window stands in for the card. Back brings the card again, and so does starting
  // from a card with several launches, whose other rows still have their shortcuts.
  function pickCrew(p) {
    const ids = [].concat(launch?.productId ?? p.id);
    const again = () => {
      const s = ctx.getState();
      if (!s || s.gameOver || launch || letter || (shown && !elsewhere(shown))) return;
      if (showBatch(s, ids)) launch.asked = true;
    };
    closeLaunch();
    openStartWork(ctx, { kind: 'update', productId: p.id }, { back: again, onStarted: ids.length > 1 ? again : null });
  }

  // "Start v{n+1} with the same team" and "Run {channel} again", after the new product where the card offers it.
  function nextSteps(s, p, { offerNew = false, onStarted = null } = {}) {
    const row = h('div.lnext');
    const done = (btn, text) => btn.replaceWith(h('span.pill.good', null, icon('check', { size: 12 }), ` ${text}`));
    const crew = crewFor(s, p);
    const updating = (s.projects ?? []).some((j) => j.productId === p.id && ['update', 'migration'].includes(j.kind));
    const another = offerNew && !p.killed ? newProduct(p) : null;
    if (another) row.append(another.btn);
    // At the calmer pace the office offers new versions itself, so the card doesn't.
    if (!p.killed && !updating && !B.pace?.enabled) {
      const free = (st) => (crew?.[1].team ?? []).map((id) => st.staff.find((x) => x.id === id)).filter((x) => x && isAvailable(x) && x.assignment?.type !== 'project');
      const n = free(s).length;
      const btn = h('button.btn', { onclick: () => {
        // With nobody to carry over, the player picks who works on it.
        if (!free(ctx.getState()).length) { pickCrew(p); return; }
        const res = ctx.act({ type: 'startProject', kind: 'update', productId: p.id });
        if (!res.ok) return;
        const st = ctx.getState();
        const projectId = res.projectId ?? st.projects.find((j) => j.productId === p.id && j.kind === 'update')?.id;
        let moved = 0;
        if (projectId) for (const x of free(st)) if (ctx.act({ type: 'assign', staffId: x.id, assignment: { type: 'project', targetId: projectId } }).ok) moved++;
        ctx.sfx('confirm');
        done(btn, moved ? `v${p.version + 1} underway with ${moved} ${moved === 1 ? 'person' : 'people'}` : `v${p.version + 1} underway`);
        another?.relabel();
        onStarted?.();
      } }, icon('update', { size: 14 }), n ? ` Start v${p.version + 1} with the same team` : ` Start v${p.version + 1}`);
      row.append(btn);
    }
    const key = `p:${p.id}`;
    const ch = lastChannel.get(key) ?? (crew ? lastChannel.get(`j:${crew[0]}`) : null);
    const running = (s.campaigns ?? []).some((c) => c.productId === p.id && c.channel === ch);
    // With a campaign of its own at every release, only a big one is worth buying again.
    if (ch && CHANNEL[ch] && !p.killed && !running && (!audienceOn() || BIG_CAMPAIGNS.includes(ch))) {
      const cost = campaignCost(s, ch);
      const btn = h('button.btn', { onclick: () => {
        if (!ctx.act({ type: 'runCampaign', channel: ch, productId: p.id, projectId: null }).ok) return;
        ctx.sfx('coin');
        done(btn, `${CHANNEL[ch].name} is live`);
      } }, icon(`channel.${ch}`, { size: 14 }), ` Run ${CHANNEL[ch].name} again`, h('span.num.lcost', { text: fmtMoney(cost) }));
      row.append(btn);
    }
    return row.childElementCount ? row : null;
  }
  let choiceBtns = [];
  let interview = null; // the open interview card's feed and transcript

  function choose(i) {
    const d = ctx.getState().pendingDecision;
    if (!d || !d.choices[i]) return;
    const res = ctx.act({ type: 'resolveDecision', choice: i });
    if (res.ok) ctx.sfx('confirm');
    else {
      const b = choiceBtns[i];
      if (b) { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); }
    }
  }

  function renderDecision(s, d) {
    ctx.unmaxYak?.();
    interview?.dispose();
    interview = d.eventId === 'ai_interview_watch' ? interviewBlock(ctx, d, ctx.controls?.renderer ?? ctx.controls?.getRenderer?.() ?? null) : null;
    const leader = isLeadership(d);
    const subject = s.staff.find((p) => p.id === d.subjectId)
      ?? (leader ? s.staff.find((p) => p.founder) : null);
    const product = s.products.find((p) => p.id === d.subjectId);
    choiceBtns = d.choices.map((c, i) => {
      const later = DELAYED.test(c.hint ?? '');
      const off = c.available === false;
      return h(`button.choice${off ? '.unavail' : ''}`, { onclick: () => choose(i), title: off ? c.reason ?? '' : '' },
        h('span.ckey.num', { text: String(i + 1) }),
        h('span.cbody', null,
          h('b.clabel', { text: c.label }),
          c.hint ? h('span.chint', null, later ? icon('hourglass', { size: 13, title: 'Effects arrive later' }) : null, later ? ' ' : null, c.hint) : null,
          off && c.reason && c.reason !== c.hint ? h('span.creason', null, icon('lock', { size: 12 }), ` ${c.reason}`) : null));
    });
    const body = leader && subject
      ? h('div.leader', null,
        h('div.lport', null, portraitLive(subject, 88), h('b.small', { text: subject.name.split(' ')[0] }), roleChip(subject.role)),
        h('div.bubble', null, h('p', { text: d.text })))
      : h('div.dtext', null,
        subject ? h('div.subj', null, portrait(subject, 44), h('div', null, h('b', { text: subject.name }), h('div', null, roleChip(subject.role)))) : null,
        product ? h('span.pill.ink', null, icon('product', { size: 12 }), ` ${product.name}`) : null,
        h('p', { text: d.text }), interview?.el);
    const dock = h('div.modal-dock');
    // A postmortem opens with the incident's resolution: back up, how long, what it cost, what helped and hurt.
    const res = resolutionFor(d, s);
    shownRes = res;
    const head = res
      ? h('div.mhead', null, icon('check', { size: 24 }), h('h2', { text: res.severity != null ? backUpTitle(s, res) : recoveryText(s, res) }), h('span.spacer'),
        h('span.mtag', { text: 'Postmortem' }))
      : h('div.mhead', null, icon(leader ? 'idea' : 'decision', { size: 24 }), h('h2', { text: d.title }), h('span.spacer'),
        h('span.mtag', { text: leader ? 'Leadership idea' : 'Decision' }));
    const card = h(`div.modal.decision${leader ? '.lead' : ''}${res ? '.incdone' : ''}`, null,
      head,
      h('div.mbody', null, res ? resolutionBlock(s, res) : null, res ? h('b.incq', { text: d.title }) : null, body, h('div.choices', null, ...choiceBtns),
        h('div.small.muted.keys', null, 'Press ', h('span.kbd', { text: '1' }), ` to `, h('span.kbd', { text: String(d.choices.length) }), ' to choose. The week waits for you.')),
      dock);
    backdrop.replaceChildren(card);
    // Decisions dock to the right with a light dim so the office stays readable behind them.
    backdrop.classList.add('docked');
    backdrop.style.display = '';
    toasts.setDock(dock);
    ctx.sfx('decision');
  }

  function hide() {
    backdrop.style.display = 'none';
    backdrop.replaceChildren();
    choiceBtns = [];
    interview?.dispose();
    interview = null;
    shown = null;
    restoreDock();
  }

  // Takes every card off the screen and forgets the ones waiting, without answering anything.
  // A card belongs to its launch. One still waiting when that week is well past becomes a note instead.
  function dropStale(s) {
    for (let i = queue.length - 1; i >= 0; i--) {
      const p = s.products.find((x) => x.id === queue[i]);
      const day = p?.release?.week ?? p?.launchedWeek;
      if (day != null && s.week - day > 1) missed.add(queue.splice(i, 1)[0]);
    }
  }

  // A card that opens by itself lands under whatever the player was about to press.
  function guardCard() {
    const card = backdrop.querySelector('.modal.launch');
    if (!card || !launch) return;
    card.classList.add('fresh');
    launch.timers.push(pAfter(PRESS_GUARD_MS, () => card.classList.remove('fresh')));
  }

  function reset() {
    launch?.timers.forEach(pClear);
    missed.clear();
    queue.length = 0;
    launch = null;
    letter = null;
    pendingLetter = null;
    resumeSpeed = null;
    backdrop.classList.remove('docked');
    hide();
  }

  const VERDICT = [[9, 'Instant classic'], [8, 'A hit'], [6.5, 'Solid launch'], [5, 'Mixed reviews'], [0, 'Oof']];
  const tier = (v) => (v >= 8 ? 'great' : v >= 6 ? 'ok' : v >= 4 ? 'meh' : 'bad');

  function showLaunch(s, productId) {
    const p = s.products.find((x) => x.id === productId);
    if (!p) return false;
    const prevSpeed = resumeSpeed ?? ctx.controls.getSpeed?.() ?? 1;
    resumeSpeed = null;
    ctx.controls.setSpeed?.(0);
    const reviews = (p.reviews ?? []).slice(0, 4);
    const cards = reviews.map((r) => h('div.rev', null,
      h('div.rev-top', null, pressOutlet(r.outlet), h(`span.rscore.num.${tier(r.score)}`, { text: String(r.score) })),
      h('div.rquote', { text: `"${r.quote}"` })));
    const verdict = VERDICT.find(([min]) => p.score >= min)?.[1] ?? '';
    const final = h(`div.final.${tier(p.score)}`, null, h('span.small', { text: 'Review average' }), h('b.num', { text: p.score.toFixed(1) }), h('span.verdict', { text: verdict }),
      p.scoreReason ? h('span.scorereason', { text: p.scoreReason.text }) : null);
    // A boxed product with nothing ordered asks for its first batch here; the team orders the smallest one
    // after a couple of weeks if the player leaves it.
    // While it is open the order is the card's one question, so another product is offered once it is in.
    let ordercard = null;
    const nice = () => h(`button.btn.big.lok${p.killed ? '.go' : ''}`, { onclick: () => closeLaunch() }, 'Nice!');
    const orders = awaitingFirstOrder(p) ? orderRow(ctx, p, { onOrdered: () => {
      ordercard.replaceChildren(h('span.pill.good', null, icon('check', { size: 12 }), ' First batch ordered'));
      next.prepend(newProduct(p).btn);
      ok.replaceWith(ok = nice());
    } }) : null;
    orders?.update(s);
    let ok = orders ? h('button.btn', { onclick: () => closeLaunch() }, 'Let the team order') : nice();
    const next = nextSteps(s, p, { offerNew: !orders }) ?? h('div.lnext');
    if (orders) ordercard = h('div.ordercard', null, h('b', { text: 'Order your first batch' }), h('span.small.muted', { text: 'Boxes only sell once copies are in stock.' }), orders.el);
    const master = masterLine(p);
    const dock = h('div.modal-dock');
    backdrop.classList.remove('docked');
    // A campaign that never ran heads the card, so it is read without scrolling.
    const took = audienceOn() ? p.audienceFit : null;
    const missedAds = took?.campaign === 'noCash' ? h('div.small.bad-t.fitmissed', { text: campaignLine(took) }) : null;
    const body = h('div.mbody', null, missedAds, h('div.revs', null, ...cards), final, fitCard(p, s),
      releaseBlock(p, s),
      master ? h('div.small.masterline', { text: master }) : null,
      ordercard);
    body.append(moreBelow(body));
    backdrop.replaceChildren(h('div.modal.launch', null,
      companyHead(s, h('h2', { text: p.version > 1 ? `${p.name} v${p.version} is out!` : `${p.name} launched!` }), h('span.spacer'),
        h('span.mtag', { text: 'Launch day' })),
      body,
      // Pinned under what scrolls, so the buttons are never half off the card.
      h('div.row.lfoot', null, next, h('span.spacer'), ok),
      dock));
    backdrop.style.display = '';
    toasts.setDock(dock);
    const timers = cards.map((c, i) => pAfter(350 + i * 650, () => { c.classList.add('in'); ctx.sfx('blip'); }));
    timers.push(pAfter(350 + cards.length * 650 + 250, () => { final.classList.add('in'); ctx.sfx(p.score >= 6.5 ? 'fanfare' : 'blip'); }));
    launch = { productId, prevSpeed, timers };
    return true;
  }

  // A new product's card opens at once, whether it is still waiting its turn or was already closed. An
  // update has no card, so its sign leads to the product's report. A card or letter on screen stays.
  function openLaunch(productId) {
    const s = ctx.getState();
    const p = s?.products.find((x) => x.id === productId && !x.killed);
    if (!p || launch || letter || s.gameOver || (shown && !elsewhere(shown))) return false;
    if (p.version > 1) {
      // The product's page shows what the update changed.
      if (ctx.productPage) ctx.productPage.open(productId); else ctx.open?.('reports', { productId });
      return true;
    }
    const i = queue.indexOf(productId);
    if (i >= 0) queue.splice(i, 1);
    missed.delete(productId);
    // The card that was asked for stays that launch's own: the others waiting keep their turn, and the gap
    // between cards runs from when this one closes, as after any card.
    if (!showLaunch(s, productId)) return false;
    launch.asked = true;
    return true;
  }

  // Several launches waiting at once share one card: each product's review average, verdict, best
  // quote and its own next-step shortcuts, so no result arrives on its own long after the fact.
  function showBatch(s, ids) {
    const items = ids.map((id) => s.products.find((x) => x.id === id)).filter(Boolean);
    if (items.length < 2) return items.length === 1 ? showLaunch(s, items[0].id) : false;
    const prevSpeed = resumeSpeed ?? ctx.controls.getSpeed?.() ?? 1;
    resumeSpeed = null;
    ctx.controls.setSpeed?.(0);
    const ordering = new Set();
    const rows = items.map((p) => {
      const best = [...(p.reviews ?? [])].sort((a, b) => b.score - a.score)[0];
      const verdict = VERDICT.find(([min]) => p.score >= min)?.[1] ?? '';
      return h('div.lbrow', null,
        h('div.lbhead', null, icon('launch', { size: 18 }), h('b', { text: p.version > 1 ? `${p.name} v${p.version}` : p.name }),
          h('span.small.muted', { text: p.version > 1 ? 'update' : 'new' }), h('span.spacer'),
          h(`span.lbscore.num.${tier(p.score)}`, { text: p.score.toFixed(1) }), h('span.verdict.small', { text: verdict })),
        p.scoreReason ? h('div.small.scorereason', { text: p.scoreReason.text }) : null,
        audienceOn() && p.audienceFit ? h(`div.small.fitcampaign${p.audienceFit.campaign === 'noCash' ? '.bad-t' : ''}`, { text: `${verdictLine(p.audience, p.audienceFit.met)}. ${campaignLine(p.audienceFit, campaignNow(s, p), s?.brand)}` }) : null,
        releaseBlock(p, s),
        best ? h('div.batch-review', null, pressOutlet(best.outlet, { compact: true }), h('div.rquote.small', { text: `"${best.quote}"` })) : null,
        (() => {
          if (!awaitingFirstOrder(p)) return null;
          const card = h('div.ordercard');
          ordering.add(p.id);
          const orders = orderRow(ctx, p, { compact: true, onOrdered: () => {
            card.replaceChildren(h('span.pill.good', null, icon('check', { size: 12 }), ' First batch ordered'));
            ordering.delete(p.id);
            offer();
          } });
          orders.update(s);
          card.append(h('b', { text: `Order ${p.name}'s first batch` }), orders.el);
          return card;
        })(),
        nextSteps(s, p, { onStarted: () => offer() }));
    });
    // One button for the card, by the footer's Nice!: a button in a row would take the other rows' results and
    // orders off the screen. It waits while any first batch is still to order, and names the newest team free.
    const another = h('div.lnext');
    const offer = () => {
      if (ordering.size) return;
      const live = [...items].reverse().filter((p) => !p.killed);
      const pick = live.find((p) => crewNow(p).length) ?? live[0];
      another.replaceChildren(...(pick ? [newProduct(pick, { named: true }).btn] : []));
    };
    offer();
    const ok = h('button.btn.go.big', { onclick: () => closeLaunch() }, 'Nice!');
    const dock = h('div.modal-dock');
    backdrop.classList.remove('docked');
    const body = h('div.mbody', null, h('div.lbrows', null, ...rows));
    body.append(moreBelow(body));
    backdrop.replaceChildren(h('div.modal.launch.batch', null,
      companyHead(s, h('h2', { text: `${items.length} launches` }), h('span.spacer'), h('span.mtag', { text: 'Launch day' })),
      body,
      h('div.row.lfoot', null, another, h('span.spacer'), ok),
      dock));
    backdrop.style.display = '';
    toasts.setDock(dock);
    ctx.sfx(items.some((p) => p.score >= 6.5) ? 'fanfare' : 'blip');
    launch = { productId: items.map((p) => p.id), prevSpeed, timers: [] };
    return true;
  }

  function closeLaunch() {
    if (!launch) return;
    launch.timers.forEach(pClear);
    if ((ctx.controls.getSpeed?.() ?? 0) === 0) ctx.controls.setSpeed?.(launch.prevSpeed);
    for (const id of [].concat(launch.productId)) scened.delete(id);
    launch = null;
    playSinceCard = 0;
    cardClosedAt = ctx.controls.attention?.playSeconds ?? -Infinity;
    backdrop.style.display = 'none';
    backdrop.replaceChildren();
    restoreDock();
    ctx.sfx('close');
  }

  // With the attention clock (ask queue on) the gap is its play seconds, so it counts exactly what the
  // other cards count; without it the UI's own running-play total does. A clock that restarted (a new
  // game) forgets the old close.
  // A launch that played its scene skips the gap, and every launch waiting with it shares the card.
  function launchGapOver() {
    if (queue.some((id) => scened.has(id))) return true;
    const clock = ctx.controls.attention;
    const need = launchGapMs((ctx.controls.getSpeed?.() ?? 1) > 1);
    if (!clock) return playSinceCard >= need;
    if (clock.playSeconds < cardClosedAt) cardClosedAt = -Infinity;
    return clock.playSeconds - cardClosedAt >= need / 1000;
  }

  function update(s, { holdLaunch = false } = {}) {
    // Running play since the last launch card closed: paused time and time under a card or decision don't count.
    const t = pnow();
    if (t > lastT && !shown && !launch && !s.pendingDecision && (ctx.controls.getSpeed?.() ?? 0) > 0) playSinceCard += t - lastT;
    lastT = t;
    remember(s);
    dropStale(s);
    // A letter that expired or was answered elsewhere leaves its card.
    if (letter) { const lm = (s.mail ?? []).find((x) => x.id === letter.mailId); if (!lm || !hasOpenChoice(lm)) closeLetter(); }
    const d = s.pendingDecision;
    if (d && d !== shown) {
      // A decision outranks a letter card and launch results; put an open letter or launch back in line.
      if (letter) { pendingLetter = letter.mailId; resumeSpeed = letter.prevSpeed; letter = null; }
      if (launch) { const ids = [].concat(launch.productId); launch.timers.forEach(pClear); resumeSpeed = launch.prevSpeed; launch = null; queue.unshift(...ids); }
      shown = d;
      if (elsewhere(d)) { ctx.unmaxYak?.(); choiceBtns = []; shownRes = null; backdrop.style.display = 'none'; backdrop.replaceChildren(); ctx.sfx('decision'); }
      else renderDecision(s, d);
      return;
    }
    // A postmortem's resolution can arrive after its decision; redraw with the full summary.
    if (d && d === shown && shownRes && resolutionFor(d, s) !== shownRes) { renderDecision(s, d); return; }
    if (d && d === shown) interview?.sync();
    if (!d && shown) hide();
    // A launch that lands while a launch card is open joins that card.
    if (launch && !launch.asked && queue.length && !shown && !holdLaunch) {
      const ids = [...new Set([...[].concat(launch.productId), ...queue.splice(0)])];
      launch.timers.forEach(pClear);
      resumeSpeed = launch.prevSpeed;
      launch = null;
      if (showBatch(s, ids)) guardCard();
      return;
    }
    if (pendingLetter && !shown && !launch && !letter && !holdLaunch) { const id = pendingLetter; pendingLetter = null; showLetter(s, id); return; }
    // A launch result shows as it lands: it is not held for the quiet between other cards (that wait ran weeks
    // behind at speed), only for a card already up and the gap since the last launch card.
    if (!holdLaunch && !shown && !launch && !letter && queue.length && !s.gameOver && launchGapOver() &&(ctx.spacing?.clear?.() ?? true)) {
      if (queue.length > 1) { const ids = queue.splice(0); if (!showBatch(s, ids)) queue.length = 0; }
      else while (queue.length && !showLaunch(s, queue.shift()));
      guardCard();
    }
  }

  // A letter the attention queue presented, as a decision-like card: the letter, its choices and Archive
  // (ignore). It always pauses, whatever "pause while menus are open" says. Opening it reads the letter,
  // which starts its expiry clock.
  function showLetter(s, mailId) {
    const m = (s.mail ?? []).find((x) => x.id === mailId);
    // A letter that expired or was answered while it waited has nothing to decide; skip it and give back the
    // speed an interrupted card was holding.
    if (!m || !hasOpenChoice(m)) {
      if (resumeSpeed !== null) { if ((ctx.controls.getSpeed?.() ?? 0) === 0) ctx.controls.setSpeed?.(resumeSpeed); resumeSpeed = null; }
      return false;
    }
    const prevSpeed = resumeSpeed ?? ctx.controls.getSpeed?.() ?? 1;
    resumeSpeed = null;
    ctx.controls.setSpeed?.(0);
    const view = letterView(ctx, s, m, { onDone: () => closeLetter(), choiceKeys: true, showDeadline: false });
    const dock = h('div.modal-dock');
    backdrop.classList.add('docked');
    backdrop.replaceChildren(h('div.modal.decision.letterdecision', null,
      h('div.mhead', null, icon('mail', { size: 24 }), h('h2', { text: 'A letter' }), h('span.spacer'), h('span.mtag', { text: 'Letter' })),
      h('div.mbody', null, ...view.nodes),
      dock));
    backdrop.style.display = '';
    toasts.setDock(dock);
    ctx.sfx('decision');
    if (m.read == null) ctx.act({ type: 'readMail', mailId }, { quiet: true });
    letter = { mailId, prevSpeed, answer: view.answer, options: m.options ?? [] };
    return true;
  }

  function closeLetter() {
    if (!letter) return;
    if ((ctx.controls.getSpeed?.() ?? 0) === 0) ctx.controls.setSpeed?.(letter.prevSpeed);
    letter = null;
    backdrop.style.display = 'none';
    backdrop.replaceChildren();
    restoreDock();
    ctx.sfx('close');
  }

  // Opens the letter now, or as soon as no decision or launch card is on screen.
  function openLetter(s, mailId) {
    if (letter?.mailId === mailId) return;
    if (shown || launch || letter) { pendingLetter = mailId; return; }
    showLetter(s, mailId);
  }

  function queueLaunch(productId) {
    if (!queue.includes(productId)) queue.push(productId);
    if (queue.length > 6) queue.splice(0, queue.length - 6);
  }

  // Returns true when the modal consumed the key.
  function onKey(e) {
    // A letter or a launch card holds the screen, so Tab goes round it.
    if (e.key === 'Tab' && (letter || launch)) { e.preventDefault(); tabWithin(backdrop, e.shiftKey); return true; }
    const onCard = pressesControl(e) && backdrop.contains(e.target);
    if (letter) {
      const n = Number(e.key);
      if (!onCard) e.preventDefault();
      // Archive (ignore) is the way to skip a letter; Escape does not close it.
      if (n >= 1 && n <= letter.options.length && letter.options[n - 1].available !== false) letter.answer(n - 1);
      return true;
    }
    if (launch) {
      // A card that takes no press takes no key either, a focused button's included.
      if (backdrop.querySelector('.modal.launch.fresh')) { e.preventDefault(); return true; }
      // Enter or Space on a focused button presses that button, not the card's way out.
      if ((e.key === 'Enter' || e.code === 'Space') && backdrop.contains(e.target?.closest?.('button'))) return true;
      if (e.key === 'Enter' || e.code === 'Space' || e.key === 'Escape' || e.key === '1') { e.preventDefault(); closeLaunch(); }
      else e.preventDefault();
      return true;
    }
    if (!shown) return false;
    if (decisionKey(e)) { e.preventDefault(); return true; }
    const n = Number(e.key);
    if (n >= 1 && n <= shown.choices.length) { e.preventDefault(); choose(n - 1); return true; }
    // Space on a focused control presses it, on this card or beside it; with nothing focused the card holds it.
    if (e.code === 'Space' && pressesControl(e)) return true;
    if (e.code === 'Space' || e.key === 'Escape' || /^[a-z]$/i.test(e.key)) { e.preventDefault(); return true; }
    return false;
  }

  // Puts away a card that asks for nothing: launch results.
  function dismiss() { closeLaunch(); }

  // A letter card waits for an answer as a question does: closed without one, nothing brings it back.
  return { update, onKey, queueLaunch, openLaunch, openLetter, reset, dismiss, missed, get asking() { return !!letter || (!!shown && !elsewhere(shown)); }, get open() { return !!shown || !!launch || !!letter; }, get launchOpen() { return !!launch; }, get letterOpen() { return !!letter; } };
}
