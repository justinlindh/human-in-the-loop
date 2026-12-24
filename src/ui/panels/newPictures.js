// The new product chosen by picture: one row of slots showing what is picked, and under it the pictures for
// whichever slot is pressed. The price, the time and every consequence stay with Start building.
import { h, setText, setClass, setHidden, toggleClass, fmtMoney, dateOf } from '../dom.js';
import { ANGLES, MODELS, B, MODEL, CATEGORY, ANGLE, trendMult, trendPct } from '../content.js';
import { stars, ideaBy, portrait } from '../widgets.js';
import { icon, hasArt } from '../icons.js';
import { categoryOutlook } from '../../sim/market.js';
import { modelCostPerCustomer } from '../../sim/economy.js';
import { compatibilityMult } from '../../sim/web2.js';
import { startPreview, nameList } from './startPreview.js';
import { moreBelow } from '../moreBelow.js';

const SIZE_NAME = { small: 'Small', medium: 'Medium', large: 'Large' };
const FACES = 3;
// Approaches and models with no picture in public/icons show one of these.
const ANGLE_STAND_IN = { boxed: '📦', web: '🌐', mobile: '📱', api: '🔌', freemium: '🎁', onprem: '🗄️', copilot: '🧑‍✈️', summarizer: '📝', workflow: '🔀', agent: '🤖', native: '✨', voice: '🎙️', vertical: '🎯' };
const picture = (name, standIn, size) => (hasArt(name) ? icon(name, { size }) : h('span.nx-standin', { text: standIn }));
const anglePic = (id, size) => picture(`angle.${id}`, ANGLE_STAND_IN[id] ?? '?', size);
const modelPic = (id, size) => picture(`model.${id}`, MODEL[id]?.name[0] ?? '?', size);

const trendNote = (mult) => (mult === 1 ? null : `${mult > 1 ? 'going up' : 'going down'} ${trendPct(mult)}`);
const trendMark = (mult) => (mult === 1 ? null : h(`span.nx-ptrend.${mult > 1 ? 'up' : 'down'}`, null, icon(mult > 1 ? 'arrow.up' : 'arrow.down', { size: 12 })));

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
  const open = (id) => { show(id); box?.dispatchEvent(new Event('scroll')); };
  const slot = (id, label, art, name) => {
    const pic = h('span.nx-slotart', null, art);
    const text = h('span.nx-slotname', { text: name });
    const c = h(`button.nx-slot.nx-slot-${id}`, { type: 'button', 'aria-label': `${label}: ${name}`, onclick: () => open(id) }, pic, text);
    slots.set(id, c);
    return { el: c, pic, text };
  };
  const group = (id, head, aside, ...body) => {
    const g = h('section.nx-options', { dataset: { options: id } },
      h('div.nx-sechead', null, h('h3', { text: head }), aside ? h('span', { text: aside }) : null), ...body);
    groups.set(id, g);
    return g;
  };
  // One picture to choose. `said` is its full account, shown under the slots while it is the one chosen.
  const tile = (on, locked, onclick, art, name, price, said, ...marks) => {
    const b = h('button.nx-tile', { type: 'button', disabled: !!locked, 'aria-pressed': String(!!on), 'aria-label': [name, price, said].filter(Boolean).join(', '), onclick },
      h('span.nx-tileart', null, art), h('b', { text: name }), price ? h('span.num', { text: price }) : null, ...marks);
    toggleClass(b, 'on', on);
    return b;
  };
  const pick = (key, value) => () => { form[key] = value; refresh(); };
  const about = {};

  // What kind
  const later = [];
  const kinds = [];
  for (const { id, unlocked, arrives } of categoryOutlook(s)) {
    const c = CATEGORY[id];
    if (!c) continue;
    if (!unlocked) { later.push(`${c.name} (${/^\d{4}$/.test(arrives) ? arrives : arrives?.toLowerCase()})`); continue; }
    const fit = form.angle ? s.discoveredCombos?.[`${id}:${form.angle}`] : undefined;
    const mine = s.products.find((p) => !p.killed && p.category === id);
    const price = fmtMoney(boxed ? B.preinternet.price : c.price);
    const said = [
      boxed ? `${price} a box` : `${price} a month`,
      c.compliance ? 'has rules to meet' : null,
      mine ? `you have ${mine.name}` : null,
      trendNote(trendMult(s, 'category', id)),
    ].filter(Boolean).join(' · ');
    // The price alone is already on the picture, so the line shows only when there is more to say.
    if (form.category === id && said.includes('·')) about.category = said;
    kinds.push(tile(form.category === id, false, pick('category', id), icon(`cat.${id}`, { size: 44 }), c.name, price, said,
      fit !== undefined ? stars(fit) : null, trendMark(trendMult(s, 'category', id))));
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
    made.push(tile(form.angle === a.id, false, pick('angle', a.id), anglePic(a.id, 44), a.name, null, said,
      fit !== undefined ? stars(fit) : null, trendMark(trendMult(s, 'angle', a.id))));
  }

  // Whose model
  const cat = CATEGORY[form.category];
  const vendors = modelNeeded ? MODELS.map((m) => {
    const ms = s.models[m.id] ?? {};
    const ok = ms.available && !ms.deprecated;
    const price = ok ? `$${modelCostPerCustomer(s, m.id).toFixed(2)}` : null;
    const said = [
      ok ? `Brains ${Math.round(ms.capability ?? m.capability)} · Guardrails ${Math.round(m.guardrails * 100)} · Trust ${Math.round(m.trust * 100)}` : ms.deprecated ? 'Deprecated' : `Not out yet${m.releaseYear ? `, ${m.releaseYear}` : ''}`,
      !ok ? null : m.complianceOk ? 'passes compliance' : cat?.compliance ? 'fails compliance, and buyers here will balk' : 'fails compliance',
    ].filter(Boolean).join(' · ');
    if (form.model === m.id) about.model = said;
    return tile(form.model === m.id, !ok, pick('model', m.id), modelPic(m.id, 44), `${m.name} v${ms.version ?? 1}`, price, said);
  }) : [];

  // How big
  const sizes = Object.entries(B.sizes).map(([id, sz]) => {
    const locked = s.officeStage < (sz.minStage ?? 0);
    const pts = Math.round(sz.points * (1 + (B.pointsGrowthPerYear ?? 0.1) * dateOf(s.week).yearIndex) * compatibilityMult(s, form.angle));
    const said = locked ? 'needs a bigger office' : `${pts} work points to finish. A bigger one draws more customers.`;
    if (form.size === id) about.size = said;
    return tile(form.size === id, locked, pick('size', id), icon(`size.${id}`, { size: 44 }), SIZE_NAME[id], locked ? null : fmtMoney(sz.cost), said);
  });

  const kindSlot = slot('category', 'Kind of app', cat ? icon(`cat.${cat.id}`, { size: 40 }) : '?', cat?.name ?? 'Kind?');
  const madeSlot = slot('angle', 'Approach', form.angle ? anglePic(form.angle, 40) : '?', ANGLE[form.angle]?.name ?? 'Made how?');
  const modelSlot = modelNeeded ? slot('model', 'Model', modelPic(form.model, 40), MODEL[form.model]?.name ?? 'Model?') : null;
  const sizeSlot = slot('size', 'Size', icon(`size.${form.size}`, { size: 40 }), SIZE_NAME[form.size]);
  const teamSlot = slot('team', 'Team', null, '');
  const nameSlot = h('button.nx-nameslot', { type: 'button', onclick: () => open('name') }, h('span', { text: 'Called' }), h('b'), icon('dice', { size: 18 }));
  slots.set('name', nameSlot);
  const row = h('div.nx-slots', null, kindSlot.el, madeSlot.el, modelSlot?.el ?? null, sizeSlot.el, teamSlot.el);

  const fit = form.category && form.angle ? s.discoveredCombos?.[`${form.category}:${form.angle}`] : undefined;
  const pair = h('div.nx-pair', null, !form.category || !form.angle ? null
    : fit !== undefined ? ['You have shipped this pair: ', stars(fit)]
      : h('span.nx-new', { text: 'New pair: how well it fits is unknown.' }));
  const detail = (id) => (about[id] ? h('div.nx-about', { text: about[id] }) : null);

  // Costs of this choice, shown whichever pictures are open.
  const warnings = [
    cat?.compliance ? `${cat.name} has rules to meet.` : null,
    modelNeeded && cat?.compliance && !MODEL[form.model]?.complianceOk ? `${MODEL[form.model]?.name} fails compliance, and buyers here will balk.` : null,
    ANGLE[form.angle]?.agentic ? `People have to check what a ${ANGLE[form.angle].name} does.` : null,
    compatibilityMult(s, form.angle) > 1 ? `Internet Exploder 6 adds ${Math.round((compatibilityMult(s, form.angle) - 1) * 100)}% to the work. A senior Legacy Whisperer on hand cuts that.` : null,
  ].filter(Boolean);
  const leaving = h('div.nx-leaving');
  const costs = h('b.num', { text: fmtMoney(B.sizes[form.size].cost) });
  const takes = h('b.num');
  const after = h('b.num');
  foot = h('div.nx-startfoot', null,
    ...warnings.map((w) => h('div.nx-warning', { text: w })), leaving, maintNote,
    h('div.nx-figures', null,
      h('span', null, 'Costs', costs), h('span', null, 'Takes', takes), h('span', null, 'Cash after', after), startBtn),
    note);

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
    setText(after, fmtMoney(st.cash - B.sizes[form.size].cost));
    setClass(after, `num${st.cash < B.sizes[form.size].cost ? ' bad-t' : ''}`);
    // The copy of the game is only played again when the choice or the week has moved.
    const key = [st.week, form.category, form.angle, form.model, form.size, [...form.team].join(), st.staff.map((p) => `${p.assignment.type}${p.assignment.targetId}`).join()].join('|');
    if (key === seen) return;
    seen = key;
    const p = blocker(st) ? null : startPreview(st, { kind: 'new', name: form.name.trim(), category: form.category, angle: form.angle, model: modelNeeded ? form.model : null, size: form.size }, [...form.team]);
    setText(takes, p?.weeks ? `${p.weeks} wk` : '?');
    leaving.replaceChildren(...(p?.leaving ?? []).map((w) => h('div', { text: w })));
    setHidden(leaving, !p?.leaving.length);
  });

  const el = h('div.nx-start.nx-pictures', null, row, pair,
    group('category', 'What kind of app?', boxed ? 'price of a box' : 'a month, each customer', detail('category'), h('div.nx-tiles', null, ...kinds),
      later.length ? h('div.nx-later', { text: `Later: ${later.join(', ')}` }) : null),
    group('angle', 'Made how?', null, detail('angle'), h('div.nx-tiles', null, ...made),
      madeLater.length ? h('div.nx-later', { text: `Later: ${madeLater.join(', ')}` }) : null),
    modelNeeded ? group('model', 'On whose model?', 'each customer, a month', detail('model'), h('div.nx-tiles', null, ...vendors)) : null,
    group('size', 'How big?', null, detail('size'), h('div.nx-tiles', null, ...sizes),
      compatibilityMult(s, form.angle) > 1 ? h('div.nx-later', { text: `Senior engineers earn Legacy Whisperer after ${B.web2.legacyLaunches} contributed compatible launches, with a free trait slot. The estimate locks when you start.` }) : null),
    group('team', 'Who builds it?', 'stronger people make it better, more make it faster', team),
    group('name', 'Call it what?', null, nameRow),
    nameSlot, foot);
  show(groups.has(form.open) ? form.open : 'category');
  // The foot stays over the foot of the drawer, so it carries the mark for what it covers.
  requestAnimationFrame(() => {
    box = foot.closest('.panel-body');
    if (box) foot.append(moreBelow(box));
  });
  return el;
}
