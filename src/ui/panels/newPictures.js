// The new product chosen by picture: one row of slots showing what is picked, and under it the pictures for
// whichever slot is pressed. The price, the time and every consequence stay with Start building.
import { h, setText, setClass, setHidden, toggleClass, fmtMoney, dateOf } from '../dom.js';
import { ANGLES, MODELS, B, MODEL, CATEGORY, ANGLE, trendMult, trendPct } from '../content.js';
import { stars, ideaBy, portrait } from '../widgets.js';
import { icon } from '../icons.js';
import { categoryOutlook } from '../../sim/market.js';
import { modelCostPerCustomer } from '../../sim/economy.js';
import { compatibilityMult } from '../../sim/web2.js';
import { startPreview, nameList } from './startPreview.js';
import { moreBelow } from '../moreBelow.js';
import { priceOf } from '../price.js';
import { leavesNoMaintenance, NO_MAINTENANCE_NOTE } from './bulkAssign.js';
import { AUDIENCES, audienceFit, audienceCampaign } from '../../sim/audience.js';
import { audienceOn, AUDIENCE_WORDS, audienceArt, askList, askSaid, likedBy, markLiked, likedKey, noListSaid } from '../audience.js';

const SIZE_NAME = { small: 'Small', medium: 'Medium', large: 'Large' };
const FACES = 3;

const trendNote = (mult) => (mult === 1 ? null : `${mult > 1 ? 'going up' : 'going down'} ${trendPct(mult)}`);
const trendMark = (mult) => (mult === 1 ? null : h(`span.hud-ptrend.${mult > 1 ? 'up' : 'down'}`, null, icon(mult > 1 ? 'arrow.up' : 'arrow.down', { size: 12 })));

// Who is picked in the form on screen under `root`, or null when there is none.
export const pickedIn = (root) => root.querySelector('[data-picked]')?.dataset.picked.split(',') ?? null;

// form is the Build panel's own, so Start reads the same choices; the team list, the name row, the start
// button and its reason are the panel's too.
export function pictureView({ s, bind, form, refresh, modelNeeded, team, nameRow, startBtn, note, blocker, maintNote, standIn }) {
  form.open ??= 'category';
  const boxed = form.angle === 'boxed';
  const slots = new Map();
  const groups = new Map();
  let foot = null, box = null;
  const show = (id) => {
    form.open = id;
    for (const [k, g] of groups) g.hidden = k !== id;
    for (const [k, c] of slots) { toggleClass(c, 'on', k === id); c.setAttribute('aria-expanded', String(k === id)); }
  };
  const open = (id) => {
    show(id);
    // Pictures that open under the foot, or below the screen, are brought up: a press has to show something.
    const tiles = [...(groups.get(id)?.querySelectorAll('.hud-tile') ?? [])];
    const first = tiles[0]?.getBoundingClientRect();
    const under = bar.getBoundingClientRect().top;
    // Who it is for is chosen by reading all three, so all of them come clear; of the others, the first is enough.
    const clear = id === 'who' ? tiles.at(-1)?.getBoundingClientRect() : first;
    if (box && first && (id === 'who' ? clear.bottom > under : first.top + 24 > under)) {
      // Only as far as that, so the slots stay near, and never the first one's top under the line that needs the player.
      const over = Math.max(box.getBoundingClientRect().top, box.closest('.panel-wrap')?.querySelector('.hud-inmenu')?.getBoundingClientRect().bottom ?? 0);
      box.scrollTop += Math.max(0, Math.min(clear.bottom - under, first.top - over));
    }
    box?.dispatchEvent(new Event('scroll'));
  };
  const slot = (id, label, art, name) => {
    const pic = h('span.hud-slotart', null, art);
    const text = h('span.hud-slotname', { text: name });
    const c = h(`button.hud-slot.hud-slot-${id}`, { type: 'button', 'aria-label': `${label}: ${name}`, onclick: () => open(id) }, pic, text);
    slots.set(id, c);
    return { el: c, pic, text };
  };
  const group = (id, head, aside, ...body) => {
    const key = audienceOn() && (id === 'category' || id === 'angle') ? likedKey(id === 'category') : null;
    const g = h('section.hud-options', { dataset: { options: id } },
      h('div.hud-sechead', null, h('h3', { text: head }), key, aside ? h('span', { text: aside }) : null), ...body);
    groups.set(id, g);
    return g;
  };
  // One picture to choose. `said` is its full account, shown under the slots while it is the one chosen.
  const tile = (on, locked, onclick, art, name, price, said, ...marks) => {
    const b = h('button.hud-tile', { type: 'button', disabled: !!locked, 'aria-pressed': String(!!on), 'aria-label': [name, price, said].filter(Boolean).join(', '), onclick },
      h('span.hud-tileart', null, art), h('b', { text: name }), price ? h('span.num', { text: price }) : null, ...marks);
    toggleClass(b, 'on', on);
    return b;
  };
  const pick = (key, value) => () => { form[key] = value; refresh(); };
  const about = {};
  // Each kind and approach tile carries the pictures of who likes it.
  const liked = (b, key, id) => { if (audienceOn()) markLiked(b, likedBy(s, key, id), form.audience); return b; };

  // What kind
  const later = [];
  const kinds = [];
  for (const { id, unlocked, arrives } of categoryOutlook(s)) {
    const c = CATEGORY[id];
    if (!c) continue;
    if (!unlocked) { later.push(`${c.name} (${/^\d{4}$/.test(arrives) ? arrives : arrives?.toLowerCase()})`); continue; }
    const fit = form.angle ? s.discoveredCombos?.[`${id}:${form.angle}`] : undefined;
    const mine = s.products.find((p) => !p.killed && p.category === id);
    const price = boxed ? fmtMoney(B.preinternet.price) : priceOf(s, id).text;
    const said = [
      boxed ? `${price} a box` : `${price} a month`,
      c.compliance ? 'has rules to meet' : null,
      mine ? `you have ${mine.name}` : null,
      trendNote(trendMult(s, 'category', id)),
    ].filter(Boolean).join(' · ');
    // The price alone is already on the picture, so the line shows only when there is more to say.
    if (form.category === id && said.includes('·')) about.category = said;
    kinds.push(liked(tile(form.category === id, false, pick('category', id), icon(`cat.${id}`, { size: 44 }), c.name, price, said,
      fit !== undefined ? stars(fit) : null, trendMark(trendMult(s, 'category', id))), 'category', id));
  }

  // How it is made
  const made = [];
  const madeLater = [];
  for (const a of ANGLES) {
    const unlocked = s.market.unlockedAngles.includes(a.id);
    if (!unlocked) { if (!a.era) madeLater.push(`${a.name} (${a.unlockYear})`); continue; }
    const fit = form.category ? s.discoveredCombos?.[`${form.category}:${a.id}`] : undefined;
    const credit = form.category ? ideaBy(s, `${form.category}:${a.id}`) : null;
    const said = [a.blurb, a.agentic ? 'People have to check it.' : null, trendNote(trendMult(s, 'angle', a.id)), credit ? `${credit}'s idea` : null].filter(Boolean).join(' · ');
    if (form.angle === a.id) about.angle = said;
    made.push(liked(tile(form.angle === a.id, false, pick('angle', a.id), icon(`angle.${a.id}`, { size: 44 }), a.name, null, said,
      fit !== undefined ? stars(fit) : null, trendMark(trendMult(s, 'angle', a.id))), 'angle', a.id));
  }

  // Whose model
  const cat = CATEGORY[form.category];
  const vendors = modelNeeded ? MODELS.map((m) => {
    const ms = s.models[m.id] ?? {};
    const ok = ms.available && !ms.deprecated;
    // A greyed picture can't be pressed to ask, so what stops it stands where the price goes.
    const why = ok ? null : ms.deprecated ? 'Deprecated' : `Not out yet${m.releaseYear ? `, ${m.releaseYear}` : ''}`;
    const price = why ?? `$${modelCostPerCustomer(s, m.id).toFixed(2)}`;
    const said = [
      ok ? `Brains ${Math.round(ms.capability ?? m.capability)} · Guardrails ${Math.round(m.guardrails * 100)} · Trust ${Math.round(m.trust * 100)}` : null,
      !ok ? null : m.complianceOk ? 'passes compliance' : cat?.compliance ? 'fails compliance, and buyers here will balk' : 'fails compliance',
    ].filter(Boolean).join(' · ');
    if (form.model === m.id) about.model = said;
    return tile(form.model === m.id, !ok, pick('model', m.id), icon(`model.${m.id}`, { size: 44 }), `${m.name} v${ms.version ?? 1}`, price, said);
  }) : [];

  // How big
  const sizes = Object.entries(B.sizes).map(([id, sz]) => {
    const locked = s.officeStage < (sz.minStage ?? 0);
    const pts = Math.round(sz.points * (1 + (B.pointsGrowthPerYear ?? 0.1) * dateOf(s.week).yearIndex) * compatibilityMult(s, form.angle));
    const said = locked ? null : `${pts} work points to finish. A bigger one draws more customers.`;
    if (form.size === id) about.size = said;
    return tile(form.size === id, locked, pick('size', id), icon(`size.${id}`, { size: 44 }), SIZE_NAME[id], locked ? 'Needs a bigger office' : fmtMoney(sz.cost), said);
  });

  // Who it is for. Nobody is picked for the player. The campaign's price is fixed when building starts.
  const forWhom = audienceOn() ? form.audience : null;
  const adPrice = h('b.num');
  const adLabel = h('span.hud-adlabel', { text: 'Campaign' });
  // Said before Start building, where the cash on hand wouldn't cover the campaign as well.
  const adShort = h('div.hud-warning.bad-t', { hidden: true });
  // Where the foot is one row, the price rides under Costs instead of taking a figure of its own.
  const adUnder = h('em.hud-adunder.num');
  const whoSays = h('div.whosays');
  const whoTiles = audienceOn() ? AUDIENCES.map((id) => {
    const { asks } = audienceFit(s, { category: form.category, angle: form.angle }, id);
    const said = asks.map((a) => `${askSaid(a, form.angle)}: ${a.met === null ? 'not known yet' : a.met ? 'met' : 'not met'}`).join(', ');
    return tile(form.audience === id, false, pick('audience', id), audienceArt(id, 56), AUDIENCE_WORDS[id].name, null, said, askList(asks, form.angle));
  }) : [];

  const kindSlot = slot('category', 'Kind of app', cat ? icon(`cat.${cat.id}`, { size: 40 }) : '?', cat?.name ?? 'Kind?');
  const madeSlot = slot('angle', 'Approach', form.angle ? icon(`angle.${form.angle}`, { size: 40 }) : '?', ANGLE[form.angle]?.name ?? 'Made how?');
  const whoSlot = audienceOn() ? slot('who', 'Who is it for?', forWhom ? audienceArt(forWhom, 40) : '?', AUDIENCE_WORDS[forWhom]?.name ?? 'For whom?') : null;
  if (whoSlot) toggleClass(whoSlot.el, 'go', !forWhom);
  const modelSlot = modelNeeded ? slot('model', 'Model', icon(`model.${form.model}`, { size: 40 }), MODEL[form.model]?.name ?? 'Model?') : null;
  const sizeSlot = slot('size', 'Size', icon(`size.${form.size}`, { size: 40 }), SIZE_NAME[form.size]);
  const teamSlot = slot('team', 'Team', null, '');
  const nameSlot = h('button.hud-nameslot', { type: 'button', onclick: () => open('name') }, h('span', { text: 'Called' }), h('b'), icon('dice', { size: 18 }));
  slots.set('name', nameSlot);
  const row = h('div.hud-slots', null, kindSlot.el, madeSlot.el, whoSlot?.el ?? null, modelSlot?.el ?? null, sizeSlot.el, teamSlot.el);

  const fit = form.category && form.angle ? s.discoveredCombos?.[`${form.category}:${form.angle}`] : undefined;
  const pair = h('div.hud-pair', null, !form.category || !form.angle ? null
    : fit !== undefined ? ['You have shipped this pair: ', stars(fit)]
      : h('span.hud-new', { text: 'New pair: how well it fits is unknown.' }));
  const detail = (id) => (about[id] ? h('div.hud-about', { text: about[id] }) : null);

  // Costs of this choice, shown whichever pictures are open.
  const warnings = [
    cat?.compliance ? `${cat.name} has rules to meet.` : null,
    modelNeeded && cat?.compliance && !MODEL[form.model]?.complianceOk ? `${MODEL[form.model]?.name} fails compliance, and buyers here will balk.` : null,
    ANGLE[form.angle]?.agentic ? `People have to check what a ${ANGLE[form.angle].name} does.` : null,
    compatibilityMult(s, form.angle) > 1 ? `Internet Exploder 6 adds ${Math.round((compatibilityMult(s, form.angle) - 1) * 100)}% to the work. A senior Legacy Whisperer on hand cuts that.` : null,
  ].filter(Boolean);
  const leaving = h('div.hud-leaving');
  const costs = h('b.num', { text: fmtMoney(B.sizes[form.size].cost) });
  const takes = h('b.num');
  const after = h('b.num');
  const risks = h('div.hud-risks', null, adShort, ...warnings.map((w) => h('div.hud-warning', { text: w })), leaving, maintNote);
  // Where the screen is too short to hold every warning at the foot, one line there counts them and opens them.
  const riskLine = h('span.hud-riskline');
  const riskMore = h('b.hud-riskmore');
  const riskKey = h('button.hud-riskkey', {
    type: 'button',
    onclick: () => { form.risksOpen = !form.risksOpen; showRisks(); },
  }, icon('warn', { size: 14 }), riskLine, riskMore);
  let riskCount = 0;
  const showRisks = () => {
    toggleClass(risks, 'open', !!form.risksOpen);
    riskKey.setAttribute('aria-expanded', String(!!form.risksOpen));
    riskKey.dataset.count = String(riskCount);
    riskKey.setAttribute('aria-label', `Warnings: ${riskCount}`);
    setText(riskMore, form.risksOpen ? 'Less \u25B4' : riskCount > 1 ? `+${riskCount - 1} more \u25BE` : '\u25BE');
  };
  const bar = h('div.hud-bar', null, risks, riskKey,
    h('div.hud-figures', null,
      h('span', null, 'Costs', costs, audienceOn() ? adUnder : null), audienceOn() ? h('span.hud-adfig', null, adLabel, adPrice) : null, h('span', null, 'Takes', takes), h('span', null, 'Cash after', after), startBtn),
    note);
  foot = h('div.hud-startfoot', null, bar);

  let seen = '', faces = null;
  bind((st) => {
    const picked = st.staff.filter((p) => form.team.has(p.id));
    const names = picked.map((p) => p.name.split(' ')[0]);
    const who = names.length > 2 ? `${names[0]} +${names.length - 1}` : names.length ? nameList(names) : standIn(st) ?? 'Who?';
    setText(teamSlot.text, who);
    // Picking someone is the thing to do when Start is off for want of them.
    toggleClass(teamSlot.el, 'go', who === 'Who?');
    teamSlot.el.setAttribute('aria-label', `Team: ${names.join(', ') || who}`);
    const ids = picked.map((p) => p.id).join();
    if (ids !== faces) {
      faces = ids;
      teamSlot.pic.replaceChildren(...(picked.length ? picked.slice(0, FACES).map((p) => portrait(p, picked.length > 1 ? 28 : 40)) : ['?']));
    }
    // The office rings the people this would put on it, for as long as the form is up.
    teamSlot.el.dataset.picked = [...form.team].join();
    setText(nameSlot.querySelector('b'), form.name.trim() || 'something');
    nameSlot.setAttribute('aria-label', `Name: ${form.name}`);
    // The campaign is paid at launch, but what is left after it is counted now, on today's cash.
    const c = audienceOn() && form.audience ? audienceCampaign(st, form.audience) : null;
    const left = st.cash - B.sizes[form.size].cost - (c?.cost ?? 0);
    const short = !!c && left < 0;
    setText(after, fmtMoney(left));
    setClass(after, `num${left < 0 ? ' bad-t' : ''}`);
    const shortSaid = short ? `Not enough cash yet for ${c.name}.` : '';
    setText(adShort, shortSaid);
    setHidden(adShort, !short);
    if (audienceOn()) {
      setText(adLabel, c?.name ?? 'Campaign');
      setText(adPrice, c ? fmtMoney(c.cost) : '?');
      setText(adUnder, c ? `+${fmtMoney(c.cost)} campaign` : '+ campaign');
      setClass(adPrice, `num${short ? ' bad-t' : ''}`);
      setClass(adUnder, `hud-adunder num${short ? ' bad-t' : ''}`);
      setText(whoSays, c
        ? `${c.name} starts by itself at launch: ${AUDIENCE_WORDS[form.audience].brings}. You pay ${fmtMoney(c.cost)} for it then.`
        : 'Pick who it is for. Their campaign starts by itself at launch.');
    }
    // The copy of the game is only played again when the choice or the week has moved.
    const key = [st.week, form.category, form.angle, form.model, form.size, shortSaid, [...form.team].join(), st.staff.map((p) => `${p.assignment.type}${p.assignment.targetId}`).join()].join('|');
    if (key === seen) return;
    seen = key;
    // How long it takes doesn't wait on who it is for.
    const p = blocker(st, { anyone: true }) ? null : startPreview(st, { kind: 'new', name: form.name.trim(), category: form.category, angle: form.angle, model: modelNeeded ? form.model : null, size: form.size }, [...form.team]);
    setText(takes, p?.weeks ? `${p.weeks} wk` : '?');
    leaving.replaceChildren(...(p?.leaving ?? []).map((w) => h('div', { text: w })));
    setHidden(leaving, !p?.leaving.length);
    // Maintenance first: it is the one that lets the code get messy.
    const gone = [...(p?.leaving ?? [])].sort((a, b) => /maintenance/.test(b) - /maintenance/.test(a));
    const all = [...(shortSaid ? [shortSaid] : []), ...gone, ...warnings, ...(leavesNoMaintenance(st, form.team) ? [NO_MAINTENANCE_NOTE] : [])];
    riskCount = all.length;
    setText(riskLine, all[0] ?? '');
    toggleClass(riskLine, 'bad-t', !!shortSaid);
    setHidden(riskKey, !all.length);
    showRisks();
  });

  // With an audience to pick, the pair's stars sit with the approaches, so they are not read as its fit.
  const el = h('div.hud-start.hud-pictures', null, row, audienceOn() ? null : pair,
    group('category', 'What kind of app?', boxed ? 'price of a box' : 'a month, each customer', detail('category'), h('div.hud-tiles', null, ...kinds),
      // Why prices are not the category's own, the same for every kind. A box keeps its fixed price.
      ...(boxed || !form.category ? [] : priceOf(s, form.category).why.map((text) => h('div.hud-later.hud-pricewhy', { text }))),
      later.length ? h('div.hud-later', { text: `Later: ${later.join(', ')}` }) : null),
    group('angle', 'Made how?', null, audienceOn() ? pair : null, detail('angle'), h('div.hud-tiles', null, ...made),
      madeLater.length ? h('div.hud-later', { text: `Later: ${madeLater.join(', ')}` }) : null),
    // The price sentence leads, so the foot of a short screen never covers it.
    audienceOn() ? group('who', 'Who is it for?', null, whoSays, h('div.hud-tiles.whotiles', null, ...whoTiles),
      cat && noListSaid(cat.id, cat.name) ? h('div.hud-later.hud-nolist', { text: noListSaid(cat.id, cat.name) }) : null) : null,
    modelNeeded ? group('model', 'On whose model?', 'each customer, a month', detail('model'), h('div.hud-tiles', null, ...vendors)) : null,
    group('size', 'How big?', null, detail('size'), h('div.hud-tiles', null, ...sizes),
      compatibilityMult(s, form.angle) > 1 ? h('div.hud-later', { text: `Senior engineers earn Legacy Whisperer after ${B.web2.legacyLaunches} contributed compatible launches, with a free trait slot. The estimate locks when you start.` }) : null),
    group('team', 'Who builds it?', 'stronger people make it better, more make it faster', team),
    group('name', 'Call it what?', null, nameRow),
    nameSlot, foot);
  show(groups.has(form.open) ? form.open : 'category');
  // The foot stays over the foot of the drawer, so it carries the mark for what it covers.
  requestAnimationFrame(() => {
    box = foot.closest('.panel-body');
    // In the figures' row, before Start: a short phone draws it as an arrow there.
    if (box) startBtn.before(moreBelow(box));
  });
  return el;
}
