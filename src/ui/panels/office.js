import { h, setText, fmtMoney, toggleClass } from '../dom.js';
import { OFFICE_STAGES } from '../content.js';
import { liveView } from '../widgets.js';
import { icon } from '../icons.js';
import { CATALOG, isDesk, beforeEra } from '../v2content.js';
import { placedOf, stageOf, crunchWords, ownsAll } from '../placement.js';
import { EVENTS } from '../../data/events.js';
import { weeklyCosts } from '../../sim/economy.js';
import { officeStage } from '../../sim/products.js';
import { deskCap, nextExpansion, failingHours } from '../../sim/office.js';
import { touchUI } from '../media.js';
import { hasBoombox, radioCard } from '../radio.js';
import { gateRows, fmtHave } from '../officeGate.js';
import { leftAfter } from '../officeLeft.js';
import { createChecklist } from '../hud/checklist.js';
import { B } from '../content.js';

const EFFECT_LABEL = {
  batchRelief: 'duplication cost relief', retailDemand: 'retail demand',
  staminaRecovery: 'energy recovery', meaningRecovery: 'meaning recovery', burnoutResign: 'burnout resignations',
  output: 'output', staminaDrain: 'energy drain', novelty: 'new ideas', knowledgeGain: 'learning speed',
  oversight: 'checking per person', maintenanceNeed: 'maintenance need', brandDecay: 'brand decay',
};

// Plain words for an effects map, for example "+15% stamina recovery, -2% output".
export function effectWords(effects) {
  return Object.entries(effects ?? {}).map(([k, v]) => {
    if (k === 'uptimeFloor') return failingHours(v);
    if (k === 'crunchStrain') return crunchWords(v);
    const label = EFFECT_LABEL[k] ?? k.replace(/([A-Z])/g, ' $1').toLowerCase();
    const n = Math.round(v * 100);
    return `${n > 0 ? '+' : ''}${n}% ${label}`;
  }).join(', ');
}

// Why an item cannot be bought or placed yet (a bigger office, a first award), or null.
export function itemLock(s, it) {
  const stageIx = stageOf(s);
  if (stageIx < (it.minStage ?? 0)) return `Needs ${OFFICE_STAGES[it.minStage]?.name ?? 'a bigger office'}`;
  if (it.requires === 'award' && (s.stats?.awards ?? 0) < 1) return 'Needs an award first';
  return null;
}

// Item ids the player can place right now: in era, and not locked.
export function availableItems(s) {
  return Object.values(CATALOG).filter((it) => it.kind !== 'ambition' && (!it.onlyEras || it.onlyEras.includes(s.era.id)) && !beforeEra(s, it.era) && !itemLock(s, it)).map((it) => it.id);
}

// What an item is, from its data: a desk is a workstation for one person; an item whose effects
// apply to everyone (its level-1 effects are not empty) is office-wide. Items that only help
// nearby desks say so in their adjacency line instead.
function kindTag(it) {
  if (isDesk(it.id)) return h('span.pill.kindtag.work', { title: 'A seat for one person. Nobody can work, or be hired, without one.' }, icon('seat', { size: 12 }), ' Workstation');
  if (Object.keys(it.effects?.[0] ?? {}).length) return h('span.pill.kindtag.perk', { title: 'Works for the whole office once placed. Nobody is assigned to it.' }, icon('team', { size: 12 }), ' Office-wide');
  return null;
}

// "3 more items unlock later", or null when nothing is hidden.
const laterLine = (n) => (n ? h('div.small.muted.laterline', null, icon('lock', { size: 12 }), ` ${n} more ${n === 1 ? 'item unlocks' : 'items unlock'} as the company grows.`) : null);

// The move to the next office, or the next expansion: what it needs, what you get, and the button, which
// only turns yellow once every need is met. With all of them met the list folds into one line.
function moveCard(ctx, bind, { stage, cost, title, ready, gets, label, after, doing }) {
  const list = createChecklist(title);
  const thin = h('div.small.warn.moveleft');
  const done = h('b.moveready', { text: ready });
  const btn = h('button.btn', { onclick: () => { if (ctx.act({ type: 'upgradeOffice' }).ok) ctx.sfx('confirm'); } }, icon('office'), ` ${label}`);
  bind((st) => {
    const rows = gateRows(st, stage, cost);
    const open = rows.every((r) => r.met);
    list.set(rows);
    list.el.hidden = open;
    done.hidden = !open;
    btn.disabled = !open;
    toggleClass(btn, 'go', open);
    const low = open ? leftAfter(st, after(st), cost) : null;
    thin.hidden = !low;
    if (low) setText(thin, `${doing} leaves ${fmtHave(low.left)} in the bank, ${low.weeks}.`);
  });
  return h('div.movecard', null, list.el, h('div.movefoot', null, h('div.movegets', null, done, h('div.small.muted', { text: gets }), thin), btn));
}

// Rent as the sim charges it (the work policy can discount it).
const rentOf = (s) => weeklyCosts(s).rent;

// The trade-offs come from the sim's work_policy decision choices; the card names the standing state.
const POLICY_NAME = { office: 'Office-first', hybrid: 'Hybrid', remote: 'Remote-first' };
const WORK_POLICY = (() => {
  const ev = EVENTS.work_policy ?? Object.values(EVENTS).find((e) => e.id === 'work_policy');
  const out = {};
  for (const c of ev?.choices ?? []) if (c.effects?.workPolicy) out[c.effects.workPolicy] = { name: POLICY_NAME[c.effects.workPolicy] ?? c.label, tip: c.hint ?? '' };
  return out;
})();

const ADJ_WORDS = { novelty: 'new ideas', staminaRecovery: 'energy recovery', meaningRecovery: 'meaning recovery', knowledgeGain: 'learning speed' };

function adjacencyLine(it) {
  const a = it.adjacency;
  if (!a) return null;
  // The cooler is not a flat bonus: each week people nearby get experience from the one who knows most.
  if (a.key === 'knowledgeShare') return `Weekly: a little experience from the group's expert (2+ people within ${a.radius} tiles)`;
  const gain = a.key === 'uptimeFloor' ? failingHours(a.value).replace(/^A/, 'a') : `+${Math.round(a.value * 100)}% ${ADJ_WORDS[a.key] ?? a.key}`;
  const name = a.to ? CATALOG[a.to]?.name ?? a.to : null;
  const to = name ? (/s$/i.test(name) ? name : `${name}s`) : 'desks';
  return `Nearby ${to} (within ${a.radius} tile${a.radius === 1 ? '' : 's'}): ${gain}`;
}

// The Office panel as a build palette: the stage card, then furniture and shop items to place.
export function officePanel(ctx, arg) {
  let focus = arg?.focus ?? null;
  const view = liveView(
    (s) => `${s.era?.id}|${s.workPolicy}|${stageOf(s)}|${s.office?.expansion}|${s.staff.length}|${placedOf(s).map((p) => `${p.id}${p.level}`).join()}|${s.stats?.awards ?? 0}`,
    (s, bind) => {
      const stageIx = stageOf(s);
      const stage = OFFICE_STAGES[stageIx];
      const next = officeStage(s, stageIx + 1);
      const placed = placedOf(s);
      const desks = placed.filter((p) => isDesk(p.itemId)).length;
      const full = s.staff.length >= desks;
      const cap = deskCap(s);

      const pills = h('div.row.wrap', null,
        h('span', { class: full ? 'pill warn' : 'pill good', title: 'Each desk set seats one person. Hiring needs a free desk.' },
          icon('seat', { size: 12 }), s.staff.length > desks
            ? ` ${desks} desk${desks === 1 ? '' : 's'} for ${s.staff.length} ${s.staff.length === 1 ? 'person' : 'people'}`
            : ` ${s.staff.length}/${desks} desks used`),
        h('span.pill', null, icon('rent', { size: 12 }), ` ${fmtMoney(rentOf(s))}/wk rent`),
        h('span', { class: desks >= cap ? 'pill warn' : 'pill', title: 'The most desks this office can hold' }, icon('office', { size: 12 }), desks >= cap ? ' Desk limit reached' : ` Desk limit ${cap}`),
        s.workPolicy ? h('span.pill.policy', null, icon('home', { size: 12 }), ` ${WORK_POLICY[s.workPolicy]?.name ?? s.workPolicy}`) : null);
      let right;
      if (next) {
        const rent = rentOf({ ...s, officeStage: stageIx + 1 });
        const desksAt = stageIx + 1 === 2 ? `up to ${B.hqDeskCap} desks, ` : '';
        right = moveCard(ctx, bind, {
          stage: next, cost: next.upgradeCost, title: `To move to the ${next.name}`, label: `Move · ${fmtMoney(next.upgradeCost)}`,
          ready: `Ready to move to the ${next.name}: everything's in place.`, gets: `More floor, ${desksAt}${fmtMoney(rent)}/wk rent. Your furniture comes along.`,
          doing: 'Moving', after: (st) => ({ ...st, officeStage: stageIx + 1 }),
        });
      } else {
        // At the HQ: expansion steps raise the desk cap.
        const step = nextExpansion(s);
        if (!step) right = h('span.small.muted', { text: 'The biggest office in town, fully expanded.' });
        else {
          const name = `the ${step.name}`;
          right = moveCard(ctx, bind, {
            stage: step, cost: step.upgradeCost, title: `To build ${name} (step ${step.step} of ${stage.expansions.length})`,
            label: `Build · ${fmtMoney(step.upgradeCost)}`, ready: `Ready to build ${name}: everything's in place.`,
            gets: `Room for ${B.expansionDeskStep} more desks, ${fmtMoney(step.rent)}/wk more rent.`,
            doing: 'Building', after: (st) => ({ ...st, office: { ...st.office, expansion: (st.office.expansion ?? 0) + 1 } }),
          });
        }
      }
      const policyTip = s.workPolicy && WORK_POLICY[s.workPolicy]?.tip ? h('div.small.muted.policytip', { text: WORK_POLICY[s.workPolicy].tip }) : null;
      const stageCard = h('div.card.stagecard', null,
        h('div', null, h('div.small.muted', { text: 'Your office' }), h('h2.oname', { text: stage.name })),
        h('div.col', null, pills, policyTip), h('span.spacer'), right);

      const hint = !desks ? h('div.starterhint', null, icon('seat', { size: 18 }), 'Start with desks: nobody can work (or be hired) without one.') : null;

      const card = (it) => {
        const mine = placed.filter((p) => p.itemId === it.id);
        const price = it.costs?.[0] ?? 0;
        const locked = itemLock(s, it);
        const f = it.footprint ?? { w: 1, h: 1 };
        const btn = h('button.btn.small.primary', { onclick: () => { ctx.sfx('click'); ctx.build?.enter(it.id); } }, icon('menu.build', { size: 14 }), ` Place · ${fmtMoney(price)}`);
        const why = h('span.why.small');
        // With every copy owned, the row says so and offers the one you have (a shop item's copies are numbered below).
        const full = !locked && ownsAll(s, it.id);
        const owned = full ? h('div.row.wrap.ownedrow', null,
          h('span.pill.good', null, icon('check', { size: 12 }), mine.length === 1 ? ' You own one' : ` You own ${mine.length}`),
          it.unique ? h('button.btn.small', { onclick: () => ctx.build?.openItemCard(mine[0].id) }, (mine[0].level ?? 1) < (it.costs?.length ?? 1) ? 'Upgrade, move or sell' : 'Move or sell') : null) : null;
        if (!locked && !full) bind((st) => {
          const atCap = isDesk(it.id) && placedOf(st).filter((p) => isDesk(p.itemId)).length >= deskCap(st);
          const r = atCap ? 'Desk limit reached' : st.cash < price ? 'Not enough cash' : '';
          btn.disabled = !!r; setText(why, r);
        });
        const eff = it.effects?.[0] && Object.keys(it.effects[0]).length ? effectWords(it.effects[0]) : null;
        const adj = adjacencyLine(it);
        const c = h('div.card.item.pal', { dataset: { item: it.id } },
          h('div.row', null, h('span.iico', null, icon(`item.${it.id}`, { size: 64 })),
            h('div', { style: { minWidth: 0, flex: 1 } },
              h('div.row', null, h('b.iname', { text: it.name }), h('span.spacer'), h('span.pill.num', { title: 'Footprint in tiles', text: `${f.w}x${f.h}` })),
              h('div.small.muted', { text: it.desc ?? '' }), kindTag(it))),
          eff ? h('div.small', null, h('b', { text: it.costs?.length > 1 ? 'Level 1: ' : 'Effect: ' }), eff) : null,
          adj ? h('div.small.adj', null, icon('team', { size: 12 }), ` ${adj}`) : null,
          mine.length && !(full && (it.unique || it.kind === 'furniture')) ? h('div.row.wrap.placedrow', null,
            full ? null : h('span.small.muted', { text: `Placed: ${mine.length}` }),
            ...(it.kind === 'furniture' ? [] : mine.slice(0, 6)).map((p, i) => h('button.btn.small', { title: 'Move, upgrade, or sell', onclick: () => ctx.build?.openItemCard(p.id) },
              it.costs?.length > 1 ? `#${i + 1} Lv ${p.level ?? 1}` : `#${i + 1}`))) : null,
          h('div.row', null, locked ? h('span.pill.warn', null, icon('lock', { size: 12 }), ` ${locked}`) : owned ?? btn, h('span.spacer'), locked || full ? null : why));
        toggleClass(c, 'locked', !!locked);
        return c;
      };

      // Items about AI work (era-tagged) stay hidden until their era; locked items stay hidden
      // until they unlock (the ones already placed still show).
      const inEra = Object.values(CATALOG).filter((it) => it.kind !== 'ambition' && (!it.onlyEras || it.onlyEras.includes(s.era.id)) && !beforeEra(s, it.era));
      const all = inEra.filter((it) => !itemLock(s, it) || placed.some((p) => p.itemId === it.id));
      const later = inEra.length - all.length;
      const furniture = all.filter((it) => it.kind === 'furniture').sort((a, b) => (isDesk(b.id) ? 1 : 0) - (isDesk(a.id) ? 1 : 0));
      const shop = all.filter((it) => it.kind !== 'furniture');
      return [stageCard, hasBoombox(s) ? radioCard(ctx, s, bind) : null, hint,
        h('div.section', null, h('h3', null, 'Furniture', h('span.aside', { text: touchUI() ? 'Tap a spot on the floor to place. Tap anything placed to move or sell it.' : 'Click a spot on the floor to place. Click anything placed to move or sell it.' })),
          h('div.shop', null, ...furniture.map(card))),
        h('div.section', null, h('h3', null, 'Office shop', h('span.aside', { text: 'Upgradeable. Sell for half of what you paid.' })),
          h('div.shop', null, ...shop.map(card)), laterLine(later))];
    });
  // Opened from an unlock card: scroll to the new item and flash it once.
  const showFocus = () => {
    if (!focus) return;
    const el = view.el.querySelector(`[data-item="${focus}"]`);
    focus = null;
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1800);
  };
  return { el: view.el, update: (st, f) => { view.update(st, f); if (focus) requestAnimationFrame(showFocus); } };
}
