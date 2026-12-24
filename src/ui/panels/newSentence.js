// The new product as one sentence, filled in: each word that can change is a button, and pressing it shows
// what else it can be underneath. The price, the time and every consequence stay with Start building.
import { h, setText, setClass, setHidden, toggleClass, fmtMoney, dateOf } from '../dom.js';
import { CATEGORIES, ANGLES, MODELS, B, MODEL, CATEGORY, ANGLE, trendMult, trendPct } from '../content.js';
import { stars, ideaBy } from '../widgets.js';
import { categoryOutlook } from '../../sim/market.js';
import { modelCostPerCustomer } from '../../sim/economy.js';
import { compatibilityMult } from '../../sim/web2.js';
import { startPreview, nameList } from './startPreview.js';
import { moreBelow } from '../moreBelow.js';
import { priceOf } from '../price.js';

const SIZE_WORD = { small: 'small', medium: 'medium', large: 'large' };

const trendNote = (mult) => (mult === 1 ? null : `${mult > 1 ? 'going up' : 'going down'} ${trendPct(mult)}`);

// form is the Build panel's own, so Start reads the same choices; the team list, the name row, the start
// button and its reason are the panel's too.
// Who is picked in the sentence on screen under `root`, or null when there is none.
export const pickedIn = (root) => root.querySelector('[data-picked]')?.dataset.picked.split(',') ?? null;

export function sentenceView({ s, bind, form, refresh, modelNeeded, team, nameRow, startBtn, note, blocker, maintNote, standIn }) {
  form.open ??= 'category';
  const boxed = form.angle === 'boxed';
  const chips = new Map();
  const groups = new Map();
  const show = (id) => {
    form.open = id;
    for (const [k, g] of groups) g.hidden = k !== id;
    for (const [k, c] of chips) { toggleClass(c, 'on', k === id); c.setAttribute('aria-expanded', String(k === id)); }
  };
  let foot = null, box = null;
  // Brings the options just opened into view, clear of the foot where it stays put, never past their heading.
  const reveal = (id) => {
    const g = groups.get(id);
    let box = g?.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (!box) return;
    const at = g.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    const covered = getComputedStyle(foot).position === 'sticky' ? foot.offsetHeight : 0;
    const over = at.bottom - (view.bottom - covered);
    // In a very short window the heading gives way, so the first choice is still whole.
    const choice = g.querySelector('.nx-option, button.pick, input')?.getBoundingClientRect();
    const tight = choice && choice.bottom - at.top > view.height - covered;
    if (over > 0) box.scrollTop += Math.min(over, (tight ? choice.top : at.top) - view.top);
  };
  const chip = (id, label, text) => {
    // Other options are another height, so the "More below" mark looks again.
    const c = h('button.btn.nx-chip', { type: 'button', 'aria-label': `${label}: ${text}`, onclick: () => { show(id); reveal(id); box?.dispatchEvent(new Event('scroll')); } }, text);
    chips.set(id, c);
    return c;
  };
  const group = (id, head, aside, ...body) => {
    const g = h('section.nx-options', { dataset: { options: id } },
      h('div.nx-sechead', null, h('h3', { text: head }), aside ? h('span', { text: aside }) : null), ...body);
    groups.set(id, g);
    return g;
  };
  const option = (on, locked, onclick, name, right, ...lines) => {
    const b = h('button.nx-option', { type: 'button', disabled: !!locked, 'aria-pressed': String(!!on), onclick },
      h('span.nx-otop', null, h('b', { text: name }), right ? h('span.num', { text: right }) : null),
      ...lines.filter(Boolean).map((l) => (typeof l === 'string' ? h('span.nx-onote', { text: l }) : l)));
    toggleClass(b, 'on', on);
    return b;
  };
  const pick = (key, value) => () => { form[key] = value; refresh(); };

  // What kind
  const later = [];
  const kinds = [];
  for (const { id, unlocked, arrives } of categoryOutlook(s)) {
    const c = CATEGORY[id];
    if (!c) continue;
    if (!unlocked) { later.push(`${c.name} (${/^\d{4}$/.test(arrives) ? arrives : arrives?.toLowerCase()})`); continue; }
    const fit = form.angle ? s.discoveredCombos?.[`${id}:${form.angle}`] : undefined;
    const mine = s.products.find((p) => !p.killed && p.category === id);
    const words = [
      c.compliance ? 'has rules to meet' : null,
      mine ? `you have ${mine.name}` : null,
      trendNote(trendMult(s, 'category', id)),
      fit === undefined && !mine ? 'not tried yet' : null,
    ].filter(Boolean).join(' · ');
    kinds.push(option(form.category === id, false, pick('category', id), c.name, boxed ? fmtMoney(B.preinternet.price) : priceOf(s, id).text,
      fit !== undefined ? h('span.nx-onote', null, stars(fit), ` with ${ANGLE[form.angle].name}`) : null, words || null));
  }

  // How it is made
  const made = [];
  const madeLater = [];
  for (const a of ANGLES) {
    const unlocked = s.market.unlockedAngles.includes(a.id);
    if (!unlocked) { if (!a.era) madeLater.push(`${a.name} (${a.unlockYear})`); continue; }
    const fit = form.category ? s.discoveredCombos?.[`${form.category}:${a.id}`] : undefined;
    const credit = form.category ? ideaBy(s, `${form.category}:${a.id}`) : null;
    const words = [a.agentic ? 'people have to check it' : null, trendNote(trendMult(s, 'angle', a.id)), credit ? `${credit}'s idea` : null].filter(Boolean).join(' · ');
    made.push(option(form.angle === a.id, false, pick('angle', a.id), a.name, null, a.blurb,
      fit !== undefined ? h('span.nx-onote', null, stars(fit), ' here') : form.category ? 'not tried yet' : null, words || null));
  }

  // Whose model
  const cat = CATEGORY[form.category];
  const vendors = modelNeeded ? MODELS.map((m) => {
    const ms = s.models[m.id] ?? {};
    const ok = ms.available && !ms.deprecated;
    return option(form.model === m.id, !ok, pick('model', m.id), `${m.name} v${ms.version ?? 1}`,
      ok ? `$${modelCostPerCustomer(s, m.id).toFixed(2)}` : null,
      ok ? `Brains ${Math.round(ms.capability ?? m.capability)} · Guardrails ${Math.round(m.guardrails * 100)} · Trust ${Math.round(m.trust * 100)}` : ms.deprecated ? 'Deprecated' : `Not out yet${m.releaseYear ? `, ${m.releaseYear}` : ''}`,
      !ok ? null : m.complianceOk ? 'passes compliance' : cat?.compliance ? 'fails compliance, and buyers here will balk' : 'fails compliance');
  }) : [];

  // How big
  const sizes = Object.entries(B.sizes).map(([id, sz]) => {
    const locked = s.officeStage < (sz.minStage ?? 0);
    const pts = Math.round(sz.points * (1 + (B.pointsGrowthPerYear ?? 0.1) * dateOf(s.week).yearIndex) * compatibilityMult(s, form.angle));
    return option(form.size === id, locked, pick('size', id), SIZE_WORD[id], locked ? null : fmtMoney(sz.cost), locked ? 'needs a bigger office' : `${pts} work points to finish`);
  });

  const teamChip = chip('team', 'Team', '');
  const nameChip = chip('name', 'Name', '');
  const line = h('div.nx-sentence', null,
    h('p', null, 'Build a ', chip('size', 'Size', SIZE_WORD[form.size]), ' ', chip('category', 'Kind of app', cat ? `${cat.name} app` : 'something')),
    h('p', null, 'made ', chip('angle', 'Approach', ANGLE[form.angle]?.name ?? 'somehow'),
      modelNeeded ? [' on ', chip('model', 'Model', MODEL[form.model]?.name ?? 'a model')] : null, ' with ', teamChip),
    h('p', null, 'and call it ', nameChip));

  const fit = form.category && form.angle ? s.discoveredCombos?.[`${form.category}:${form.angle}`] : undefined;
  const pair = h('div.nx-pair', null, !form.category || !form.angle ? null
    : fit !== undefined ? ['You have shipped this pair: ', stars(fit)]
      : h('span.nx-new', { text: 'New: you have not tried this pair, so how well it fits is unknown.' }));

  // Costs of this choice, shown whichever options are open.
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

  let seen = '';
  bind((st) => {
    const names = st.staff.filter((p) => form.team.has(p.id)).map((p) => p.name.split(' ')[0]);
    const who = names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.length ? nameList(names) : standIn(st) ?? 'who?';
    setText(teamChip, who);
    // Picking someone is the thing to do when Start is off for want of them.
    toggleClass(teamChip, 'go', who === 'who?');
    teamChip.setAttribute('aria-label', `Team: ${names.join(', ') || who}`);
    // The office rings the people this would put on it, for as long as the sentence is up.
    teamChip.dataset.picked = [...form.team].join();
    setText(nameChip, form.name.trim() || 'something');
    nameChip.setAttribute('aria-label', `Name: ${form.name}`);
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

  const el = h('div.nx-start', null, line, pair,
    group('category', 'What kind of app?', boxed ? 'price of a box' : 'what a customer pays, each month', h('div.nx-grid', null, ...kinds),
      // Why prices are not the category's own, the same for every kind. A box keeps its fixed price.
      ...(boxed || !form.category ? [] : priceOf(s, form.category).why.map((text) => h('div.nx-later.nx-pricewhy', { text }))),
      later.length ? h('div.nx-later', { text: `Later: ${later.join(', ')}` }) : null),
    group('angle', 'Made how?', null, h('div.nx-grid', null, ...made),
      madeLater.length ? h('div.nx-later', { text: `Later: ${madeLater.join(', ')}` }) : null),
    modelNeeded ? group('model', 'On whose model?', 'what each customer costs, a month', h('div.nx-grid', null, ...vendors)) : null,
    group('size', 'How big?', 'a bigger one draws more customers', h('div.nx-grid', null, ...sizes),
      compatibilityMult(s, form.angle) > 1 ? h('div.nx-later', { text: `Senior engineers earn Legacy Whisperer after ${B.web2.legacyLaunches} contributed compatible launches, with a free trait slot. The estimate locks when you start.` }) : null),
    group('team', 'Who builds it?', 'stronger people make it better, more make it faster', team),
    group('name', 'Call it what?', null, nameRow),
    foot);
  show(groups.has(form.open) ? form.open : 'category');
  // The foot stays over the foot of the drawer, so it carries the mark for what it covers.
  requestAnimationFrame(() => {
    box = foot.closest('.panel-body');
    if (box) foot.append(moreBelow(box));
  });
  return el;
}
