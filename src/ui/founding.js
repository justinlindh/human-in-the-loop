// "Your company": one screen over the garage. Two founders already sit at their desks with a Swap over
// each; the name is filled in, the starting year opens a timeline, and everything else waits behind
// "Color and more". The office behind is the game these choices start, so the person shown is the person
// played.
import { h, setText, fmtMoney } from './dom.js';
import { icon } from './icons.js';
import { switchEl } from './switch.js';
import { canTakeOver } from '../sim/takeover.js';
import { START_YEARS, yearCard, yearStrip, centerPicked } from './yearTimeline.js';
import { portrait } from './widgets.js';
import { traitInfo } from './content.js';
import { LOGO_COLORS } from './v2content.js';
import { STAT } from './stats.js';
import { suggestCompany } from './companyNames.js';
import { packChoices } from './packs.js';
import { ARCHETYPES, foundingWarning } from '../data/founders.js';
import { FUNDING, FUNDING_IDS } from '../data/funding.js';
import { ERA_STARTS, CAREER_MODES } from '../data/era-modes.js';
import { OFFICE_STAGES } from '../data/office.js';
import { GOALS } from '../data/goals.js';
import { goalText } from '../sim/goals.js';
import { B } from '../sim/balance.js';
import { startEndYear, draftSeed } from './storyEnd.js';

export const TAGLINES = ['Build software. Keep the humans.', 'Small team, big opinions.', 'We read the docs so you do not have to.', 'Software with a pulse.', 'Made by people, mostly.', 'Ship it, then ship it better.'];

// The one line on each card of the swap drawer.
const LINES = {
  engineer: 'Builds things that work',
  designer: 'Sees the one wrong pixel',
  researcher: 'Strange ideas, some good',
  operator: 'Calm when it all burns',
  hustler: 'Finds buyers early',
  seller: 'Closes deals at weddings',
};

const EVERY_MS = 100;
const count = (n,one, many) => `${['No', 'One', 'Two', 'Three', 'Four', 'Five'][n] ?? n} ${n === 1 ? one : many}`.toLowerCase();

// draft holds the choices; preview() returns the state they would start, with the office behind showing it.
// draft.years shows the timeline; draft.yearsFirst marks a timeline reached from the title, where Back
// leaves the screen. onLayout() follows a change in the card's size.
export function createFounding({ draft, controls, sfx, preview, onBack, onOpen, onLayout }) {
  let state = null;
  let swapping = -1;
  let placedAt = -Infinity;
  let frame = null;

  const back = h('button.btn.fc-back', { type: 'button', onclick: () => {
    sfx('click');
    if (draft.years && !draft.yearsFirst) showYears(false);
    else onBack();
  } }, 'Back');
  const tags = h('div.fc-tags');
  const card = h('div.fc-card.founding');
  const drawer = h('div.fc-drawer', { hidden: true, role: 'dialog', 'aria-label': 'Who sits at this desk?' });
  // The timeline's strip: along the bottom of the screen, or at the foot of the sheet on an upright phone.
  const strip = h('div.yt-host', { hidden: true });
  const el = h('div.fc', null, back, tags, card, drawer, strip);
  const upright = () => !!el.closest('.title[data-size="phone"]:not([data-side])');
  let inSheet = false;

  const kit = () => B.eraStarts[draft.startEra] ?? B.eraStarts.classic;
  const takeover = () => draft.startMode === 'takeover';
  const firstName = (p) => String(p?.name ?? '').split(' ')[0];
  const roleWord = (id) => (ARCHETYPES[id]?.name ?? id).replace(/^The /, '').toLowerCase();
  const founders = () => state?.staff.filter((p) => p.founder) ?? [];
  // A phone held sideways has no room over the desks, so its founders are listed on the card.
  const sideways = () => !!el.closest('.title[data-side]');
  const canPlace = () => !!controls.renderer?.screenRectOf && !sideways();
  let listed = false;

  // ---- the name, typed into one input that outlives every redraw
  const nameIn = h('input.text.fc-name', { value: draft.companyName, maxlength: 24, 'aria-label': 'Company name', placeholder: 'Company name', oninput: (e) => { draft.companyName = e.target.value; setText(error, ''); preview(); } });
  const error = h('div.fc-bad', { role: 'alert' });
  const tagIn = h('input.text', { value: draft.tagline, maxlength: 48, 'aria-label': 'Motto', placeholder: 'Motto', oninput: (e) => { draft.tagline = e.target.value; preview(); } });
  const seedIn = h('input.text.seed', { value: draft.seed, placeholder: 'Random', inputmode: 'numeric', maxlength: 9, 'aria-label': 'Seed', oninput: (e) => { draft.seed = e.target.value; setText(error, ''); }, onchange: () => reseed() });
  nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });

  const open = () => {
    if (!draft.companyName.trim()) { setText(error, 'Give your company a name.'); nameIn.focus(); return; }
    if (draft.seed.trim() && !/^\d+$/.test(draft.seed.trim())) { setText(error, 'The seed is a whole number, or leave it blank.'); draft.more = true; draw(); return; }
    sfx('click');
    onOpen(openBtn);
  };
  let openBtn = null;

  const another = (label, fn) => h('button.btn', { type: 'button', 'aria-label': label, onclick: () => { fn(); sfx('click'); } }, 'Another');
  const row = (label, ...body) => h('div.fc-row', null, h('span.fc-label', { text: label }), ...body);

  function showYears(open) {
    draft.years = open;
    draft.yearsFirst = false;
    swapping = -1;
    draw();
    onLayout?.();
    // Focus moves with the screen: to the timeline's own key, and back to the year that opened it.
    card.querySelector(open ? '.yt-choose' : '.fc-year')?.focus({ preventScroll: true });
  }

  function pickYear(id) {
    const focused = el.contains(document.activeElement);
    draft.startEra = id;
    if (!canTakeOver(id)) draft.startMode = 'garage';
    sfx('click');
    update();
    if (focused) el.querySelector(`.yt-era[data-era="${id}"]`)?.focus({ preventScroll: true });
  }

  function switchMode() {
    draft.startMode = takeover() ? 'garage' : 'takeover';
    sfx('click');
    update();
    card.querySelector('.fc-takeover')?.focus({ preventScroll: true });
  }

  // The strip stands beside the card, except in an upright phone's sheet, where it closes the sheet.
  function placeStrip() {
    strip.hidden = !draft.years;
    inSheet = !!draft.years && upright();
    strip.replaceChildren(...(draft.years ? [yearStrip(draft, pickYear)] : []));
    (inSheet ? card.querySelector('.fc-foot') : el).append(strip);
    if (draft.years && strip.isConnected) centerPicked(strip.firstChild);
  }

  // Only a takeover chooses its money here: a new company is asked once its work has started.
  function moneyRow() {
    const chosen = FUNDING[draft.funding] ?? FUNDING.bootstrapped;
    return h('div.fc-block', null,
      h('span.fc-label', { text: 'How was it funded?' }),
      h('div.fc-money', { role: 'group', 'aria-label': 'Money' }, ...FUNDING_IDS.map((id) => h(`button.btn${id === chosen.id ? '.on' : ''}`, {
        type: 'button', dataset: { fund: id }, 'aria-pressed': String(id === chosen.id),
        onclick: () => { draft.funding = id; sfx('click'); update(); },
      }, h('b', { text: FUNDING[id].name }), h('span.fc-fig', { text: fmtMoney(B.funding[id].cash) })))),
      h('div.fc-note', { text: chosen.desc ?? '' }),
      chosen.pressure ? h('div.fc-warn', { text: chosen.pressure }) : null);
  }

  function packsBlock() {
    const choices = packChoices();
    const on = choices.filter((c) => !c.locked && draft.packs.includes(c.pack.id)).length;
    const locked = choices.filter((c) => c.locked).length;
    const summary = `${on} on${locked ? `, ${locked} to earn` : ''}`;
    const head = row('Theme packs', h('button.btn.fc-packsbtn', { type: 'button', 'aria-expanded': String(!!draft.showPacks), onclick: () => { draft.showPacks = !draft.showPacks; sfx('click'); draw(); } }, summary));
    if (!draft.showPacks) return [head];
    return [head,
      h('div.fc-note', { text: 'Looks and words only; a pack never changes how strong the company is.' }),
      ...choices.map(({ pack, locked: shut, hint }) => {
        const isOn = !shut && draft.packs.includes(pack.id);
        const sw = switchEl({
          label: pack.name, on: isOn, disabled: shut,
          onclick: () => { draft.packs = isOn ? draft.packs.filter((id) => id !== pack.id) : [...draft.packs, pack.id]; sfx('click'); update(); },
        });
        return h(`div.packrow${shut ? '.locked' : ''}`, { dataset: { pack: pack.id } },
          h('div', null, h('b', { text: pack.name }), h('div.fc-note', { text: shut ? `Locked: ${hint}` : pack.blurb })), sw);
      })];
  }

  function moreRows() {
    return [
      h('div.fc-block', null, h('span.fc-label', { text: 'Color' }),
        h('div.swatches', null, ...LOGO_COLORS.map((c, i) => h(`button.swatch${c === draft.logoColor ? '.on' : ''}`, {
          type: 'button', style: { background: c }, 'aria-label': `Color ${i + 1}`, 'aria-pressed': String(c === draft.logoColor),
          onclick: () => { draft.logoColor = c; sfx('click'); update(); },
        })))),
      h('div.fc-block', null, h('span.fc-label', { text: 'Motto' }),
        h('div.fc-line', null, tagIn, another('Another motto', () => { draft.tagline = TAGLINES[(TAGLINES.indexOf(draft.tagline) + 1) % TAGLINES.length]; tagIn.value = draft.tagline; preview(); }))),
      ...packsBlock(),
      takeover() ? moneyRow() : null,
      h('div.fc-block', null, h('span.fc-label', { text: 'Seed, to play the same game twice' }), seedIn),
    ];
  }

  // What this start costs in the final score, against an ordinary Classic game. Silent at full score.
  function scoreLine() {
    const era = takeover() ? B.takeover.scoreShare[draft.startEra] : kit().scoreShare;
    const fund = takeover() ? (B.funding[draft.funding] ?? B.funding.bootstrapped).scoreMult : 1;
    const parts = [];
    if (era < 1) parts.push(`about ${Math.round(era * 100)}% of a 2019 game`);
    if (fund < 1) parts.push(`times ${fund} for outside money`);
    return parts.length ? `Final score: ${parts.join(', ')}.` : '';
  }

  function intro() {
    const ends = `It ends in ${startEndYear(draft.startEra, takeover(), draftSeed(draft))}.`;
    if (takeover()) return `It is ${START_YEARS[draft.startEra]}. You take over a company already running. Your founders and funding built it. ${ends}`;
    const where = OFFICE_STAGES[kit().officeStage].name.toLowerCase();
    return `It is ${START_YEARS[draft.startEra]}. You have a ${where}, ${count(kit().desks, 'desk', 'desks')} and two people who said yes. ${ends}`;
  }

  // What a year other than 2019 changes: what pays no reward, how long it runs and what is open already.
  // All of it waits behind one button, so the card keeps to the year and the score.
  function yearFacts() {
    if (takeover() || draft.startEra === 'classic') return [];
    const shown = !!draft.showYear;
    const toggle = h('button.btn.fc-diff', {
      type: 'button', 'aria-expanded': String(shown), onclick: () => { draft.showYear = !shown; sfx('click'); draw(); },
    }, `What's different in ${START_YEARS[draft.startEra]}`);
    if (!shown) return [toggle];
    const era = ERA_STARTS[draft.startEra];
    const route = Object.values(CAREER_MODES).find((m) => m.startEra === draft.startEra);
    const unlocks = era.unlocks.map((key) => (key === 'policy.pair' ? 'AI as Pair' : key[0].toUpperCase() + key.slice(1))).join(', ');
    const skipped = era.skippedGoals.map((id) => { const g = GOALS.find((x) => x.id === id); return g ? goalText({ era: { id: draft.startEra } }, g).name : null; }).filter(Boolean).join(', ');
    const career = draft.startEra === 'preinternet' ? `${B.preinternet.weeks} weeks of boxed software, ${B.dotcom.weeks} of dot-com, ${B.web2.weeks} of Web 2.0, then twenty modern years. Earlier years pass faster.`
      : draft.startEra === 'dotcom' ? `${B.dotcom.weeks} weeks of dot-com, ${B.web2.weeks} weeks of Web 2.0, then twenty modern years.`
      : draft.startEra === 'web2' ? `${B.web2.weeks} weeks of Web 2.0, then twenty modern years. New web products include old-browser QA work.` : 'A twenty-year company career.';
    // What the year takes away comes first.
    return [
      toggle,
      skipped ? h('div.fc-note.fc-skipped', { text: `Skipped without rewards: ${skipped}.` }) : null,
      h('div.fc-note', { text: `${era.name}${route ? ` (${route.name})` : ''}. ${career}` }),
      unlocks ? h('div.fc-note', { text: `Already open: ${unlocks}. Policies start off.` }) : null,
    ].filter(Boolean);
  }

  // Where the tags can't stand in the office, the founders are listed on the card.
  function founderRows() {
    return founders().map((p, i) => h('div.fc-founder', null, portrait(p, 40),
      h('span.fc-who', { text: `${firstName(p)}, ${roleWord(draft.founders[i])}` }),
      h('button.btn.fc-swap', { type: 'button', 'aria-label': `Swap ${firstName(p)}`, onclick: () => openDrawer(i) }, 'Swap')));
  }

  function drawCard() {
    const warning = foundingWarning(draft.founders);
    const score = scoreLine();
    openBtn = h('button.btn.main.fc-open', { type: 'button', onclick: open },
      takeover() ? 'Review the company' : draft.startEra !== 'classic' ? `Start in ${START_YEARS[draft.startEra]}` : 'Open the garage');
    card.classList.toggle('more', !!draft.more);
    listed = !canPlace();
    el.classList.toggle('years', !!draft.years);
    // The frame takes the chosen year's colours; the ordinary year keeps the usual ones.
    if (draft.startEra !== 'classic') el.dataset.era = draft.startEra;
    else delete el.dataset.era;
    const year = h('button.btn.fc-year', { type: 'button', 'aria-label': `Starting year: ${START_YEARS[draft.startEra]}, ${ERA_STARTS[draft.startEra].name}. Change`, onclick: () => { sfx('click'); showYears(true); } },
      icon(`era.${draft.startEra}`, { size: listed ? 32 : 48 }),
      h('span.fc-eratext', null, h('b', { text: `${START_YEARS[draft.startEra]} · ${ERA_STARTS[draft.startEra].name}` }), h('span.fc-note', { text: takeover() ? 'Taking over a company. Change' : 'Change the year' })));
    const picked = draft.years ? yearCard(draft, { onChoose: () => { sfx('click'); showYears(false); }, onMode: switchMode }) : null;
    const body = picked ? picked.body : [
      // A short card (the founders listed on it) leads with the year and needs no title.
      ...(listed ? [year, ...founderRows()] : [h('h2', { text: 'Your company' })]),
      h('div.fc-block', null, h('span.fc-label', { text: 'Company name' }),
        h('div.fc-line', null, nameIn, another('Another name', () => { draft.companyName = suggestCompany(draft.startEra); nameIn.value = draft.companyName; setText(error, ''); preview(); }))),
      ...(draft.more ? moreRows() : []),
      listed ? null : year,
      draft.more ? null : h('p.fc-intro', { text: intro() }),
      ...yearFacts(),
    ];
    // The warnings, the cost to the score and the two keys stay in sight however long the rest grows.
    const foot = picked ? picked.foot : [
      warning ? h('div.fc-warn', { text: warning }) : null,
      score ? h('div.fc-score', { text: score }) : null,
      error,
      openBtn,
      h('button.btn.fc-more', { type: 'button', 'aria-expanded': String(!!draft.more), onclick: () => { draft.more = !draft.more; sfx('click'); draw(); } }, draft.more ? 'Less' : 'Color and more'),
    ];
    const scrolled = card.querySelector('.fc-body')?.scrollTop ?? 0;
    card.replaceChildren(h('div.fc-body', null, ...body.filter(Boolean)), h('div.fc-foot', null, ...foot.filter(Boolean)));
    card.querySelector('.fc-body').scrollTop = scrolled;
    card.classList.toggle('yt-card', !!draft.years);
    placeStrip();
  }

  function drawTags() {
    if (!canPlace()) { tags.replaceChildren(); return; }
    tags.replaceChildren(...founders().map((p, i) => h('div.fc-tag', { hidden: true },
      h(`button.btn.fc-swap${swapping === i ? '.on' : ''}`, { type: 'button', 'aria-label': `Swap ${firstName(p)}, ${roleWord(draft.founders[i])}`, onclick: () => openDrawer(i) },
        h('span', { text: `${firstName(p)}, ${roleWord(draft.founders[i])}` }), h('b', { text: 'Swap' })),
      h('span.fc-stem'))));
    placedAt = -Infinity;
  }

  function place(now = performance.now()) {
    if (now - placedAt < EVERY_MS) return;
    placedAt = now;
    const boxes = founders().map((p) => controls.renderer?.screenRectOf?.({ kind: 'staff', id: p.id }));
    const corner = back.getBoundingClientRect();
    // The first tag leans left of its stem and the second right, each by all but 8px of its width.
    const spots = boxes.map((box, i) => {
      const tag = tags.children[i];
      if (!box || !tag) return null;
      const width = tag.firstChild.offsetWidth || 8;
      const reach = width - 8 + 4;
      const mid = box.left + box.width / 2;
      const x = i ? Math.min(mid, window.innerWidth - reach) : Math.max(mid, reach);
      const top = box.top - (i ? 60 : 44) - (tag.firstChild.offsetHeight || 0);
      const underBack = (i ? x - 8 : x + 8 - width) < corner.right;
      return { x, box, cramped: top < (underBack ? corner.bottom : 0) };
    });
    // Both tags go the same way, so a raised one never meets a hung one.
    const below = spots.some((s) => s?.cramped);
    tags.classList.toggle('below', below);
    spots.forEach((spot, i) => {
      const tag = tags.children[i];
      if (!tag) return;
      tag.hidden = !spot;
      if (spot) tag.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(below ? spot.box.top + spot.box.height : spot.box.top)}px)`;
    });
  }

  function openDrawer(i) {
    swapping = swapping === i ? -1 : i;
    sfx('click');
    drawDrawer();
    drawTags();
  }

  function drawDrawer() {
    drawer.hidden = swapping < 0;
    el.classList.toggle('swapping', swapping >= 0);
    if (swapping < 0) { drawer.replaceChildren(); return; }
    const who = founders()[swapping];
    const other = draft.founders[1 - swapping];
    // The person stays: only their job is chosen, so their face is shown once, by the question.
    const ask = `What does ${firstName(who) || 'this founder'} do?`;
    drawer.setAttribute('aria-label', ask);
    drawer.replaceChildren(
      h('div.fc-drawhead', null, who ? portrait(who, 40) : null, h('b', { text: ask }),
        h('button.btn.x', { type: 'button', 'aria-label': 'Close', onclick: () => openDrawer(swapping) }, '✕')),
      h('div.fc-picks', null, ...Object.values(ARCHETYPES).map((a) => {
        const sits = draft.founders[swapping] === a.id;
        const taken = other === a.id;
        const strengths = (a.strengths ?? []).filter((k) => STAT[k] && !(k === 'features' && a.builder === false)).map((k) => STAT[k].skill);
        return h(`button.btn.fc-pick${sits ? '.on' : ''}`, {
          type: 'button', disabled: taken, dataset: { archetype: a.id }, 'aria-pressed': String(sits),
          onclick: () => { draft.founders[swapping] = a.id; swapping = -1; sfx('confirm'); update(); },
        },
        h('b.fc-pickhead', { text: a.name.replace(/^The /, '') }),
        h('span', { text: LINES[a.id] ?? '' }),
        strengths.length ? h('span.fc-note', { text: `Strong: ${strengths.join(', ')}` }) : null,
        a.trait ? h('span.fc-note', { text: traitInfo(a.trait).name }) : null,
        a.builder === false ? h('span.fc-slow', { text: 'Slow at building' }) : null,
        taken ? h('span.fc-note', { text: 'Already at the other desk' }) : null);
      })));
  }

  function draw() {
    drawCard();
    drawTags();
    drawDrawer();
  }

  // Something the office behind depends on changed.
  function update() {
    state = preview();
    draw();
  }

  // A new seed changes who sits at the desks. The card is not redrawn, only its founder rows: redrawing it
  // as a field loses focus would move that field under the browser and swallow the click that took focus
  // away.
  function reseed() {
    state = preview();
    const line = card.querySelector('.fc-intro');
    if (line) setText(line, intro());
    if (listed) {
      const rows = founderRows();
      card.querySelectorAll('.fc-founder').forEach((row, i) => row.replaceWith(rows[i]));
    }
    drawTags();
    drawDrawer();
  }

  function follow() {
    frame = null;
    if (!el.isConnected) return;
    // The window turned: the founders move between the office and the card.
    if (listed === canPlace() || (draft.years && inSheet !== upright())) draw();
    place();
    frame = requestAnimationFrame(follow);
  }

  return {
    el,
    card,
    show() { update(); if (controls.renderer?.screenRectOf && frame === null) frame = requestAnimationFrame(follow); },
  };
}
