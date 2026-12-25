import { pAfter, pClear } from './pclock.js';
import { h, fmtMoney, fmtNum, calendarDate } from './dom.js';
import { scoreRun, fundingKept } from '../sim/endgame.js';
import * as sim from '../sim/index.js';
import { icon } from './icons.js';
import { moreBelow } from './moreBelow.js';
import { B } from '../sim/balance.js';
import { ERA_STARTS, CAREER_MODES, careerMode } from '../data/era-modes.js';
import { runCardData, drawRunCard, saveRunCard, copyRunCard, canCopyImage, cardFileName } from './runCard.js';

const HEADLINE = {
  ipo: ['IPO day!', 'The bell rang. Your company is public.'],
  acquired: ['Acquired!', 'Someone bigger bought what you built.'],
  leader: ['Category leader', 'You own the categories that matter.'],
  runway: ['Out of runway', 'The cash ran out and stayed out.'],
  collapse: ['The lab collapsed', 'Nobody left could keep the lights on.'],
  anniversary: ['Twenty years!', 'Two decades of software, people, and one very old server. Happy anniversary.'],
};

// Retiring reuses the IPO or acquisition headline with a nod to the choice.
const RETIRED = {
  ipo: ['Retired at the bell', 'You took the company public and handed over the keys.'],
  acquired: ['Retired: acquired!', 'You said yes to the offer and walked out on your own terms.'],
  ambition: ['Retired on your own terms', 'You reached what you were for, and handed over the keys.'],
};

const BREAKDOWN = [
  ['valuation', 'Valuation points'], ['brand', 'Brand'], ['wellbeing', 'Staff wellbeing'],
  ['caught', 'Incidents caught'], ['breaches', 'Attacks that got through'], ['resignations', 'Resignations'],
];

// The breakdown rows that count events, and the run stat each counts.
const COUNTED = { caught: 'caught', breaches: 'breaches', resignations: 'resignations' };

// A shot that never reports its wide view still gives the player their score.
const MAX_HOLD_MS = 12000;
// The wide view is on its own for a moment before the score covers it.
const WIDE_BEAT_MS = 800;
// The score's own fade in (.hitl .gameover in 10-screens.css).
const FADE_MS = 400;

// End-of-run screen: headline, score breakdown, epilogue lines revealed one at a time.
// While the camera films the end of a run (window event hitl:ending, phases start to wide) the screen
// waits; `onHold` hears that the wait began.
export function createGameOver({ layer, controls, sfx, act, onHold = () => {}, parts = () => false, putAway = () => {} }) {
  const root = h('div.gameover');
  root.style.display = 'none';
  layer.append(root);
  let shown = null;
  let timers = [];
  let holding = false;
  let safety = null;
  let beat = null;
  // True from the start of a filmed end until the score has faded all the way in: the interface behind it
  // stays away that long, so it never shows through at full strength.
  let veiled = false;

  function release() {
    holding = false;
    pClear(safety);
    pClear(beat);
  }
  addEventListener('hitl:ending', (e) => {
    const { phase, skipped } = e.detail ?? {};
    if (phase === 'start') {
      release();
      holding = true;
      veiled = true;
      safety = pAfter(MAX_HOLD_MS, release);
      onHold();
    } else if (!holding) return;
    else if (phase === 'wide' && !skipped) beat = pAfter(WIDE_BEAT_MS, release);
    else if (phase === 'wide' || phase === 'end') release();
  });
  // Nobody is watching a hidden tab: the score is there when they come back.
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

  function show(s) {
    const g = s.gameOver;
    shown = g;
    timers.forEach(pClear);
    timers = [];
    const [title, sub] = (g.reason === 'anniversary' && s.founding?.earlyChapters?.length
      ? careerMode(s) === 'long_career'
        ? [`${CAREER_MODES.long_career.name}, complete`, 'From a box on a shelf to the modern run: every chapter and twenty modern years are done. The company can keep going.']
        : ['A career worth keeping', 'The early chapter and twenty modern years are complete. The company can keep going.']
      : g.reason === 'retired' ? RETIRED[g.retiredVia] : HEADLINE[g.reason]) ?? [g.won ? 'You won' : 'Game over', ''];
    const run = scoreRun(s);
    const d = calendarDate(s);
    const lines = (g.epilogue ?? []).map((t) => h('p.epi', { text: t }));
    const rows = BREAKDOWN.map(([k, label]) => {
      const v = Math.round(run.breakdown[k]) || 0;
      // A counted row says how many and what each is worth, so "Attacks that got through -200" is one attack, not a total of 200.
      const n = COUNTED[k] ? s.stats?.[COUNTED[k]] ?? 0 : null;
      const text = n === null ? label : n === 0 ? `${label} (none)` : `${label} (${fmtNum(n)} × ${fmtNum(Math.round(Math.abs(v) / n))})`;
      return h('div.kv', null, h('span', { text }), h(`b.num${v < 0 ? '.bad-t' : ''}`, { text: `${v > 0 ? '+' : ''}${fmtNum(v)}` }));
    });
    // Multipliers under the raw rows, so the breakdown lands exactly on the score.
    const raw = Math.max(0, Object.values(run.breakdown).reduce((a, v) => a + v, 0));
    rows.push(h('div.kv.sum', null, h('span', { text: 'Points' }), h('b.num', { text: fmtNum(Math.round(raw)) })));
    if (!g.won) rows.push(h('div.kv', null, h('span', { text: 'Run lost' }), h('b.num.bad-t', { text: 'x0.5' })));
    if (s.flags?.diluted) rows.push(h('div.kv', null, h('span', { text: 'VC dilution' }), h('b.num.bad-t', { text: `x${B.dilutionScoreMult}` })));
    const funding = fundingKept(s);
    if (funding !== 1) rows.push(h('div.kv', null, h('span', { text: 'Funding' }), h('b.num', { text: `x${funding}` })));
    if (s.flags?.incubatorCut) rows.push(h('div.kv', null, h('span', { text: 'Incubator cut' }), h('b.num', { text: `x${1 - s.flags.incubatorCut}` })));
    // The era multiplier is the dial that keeps an earlier start's score at its stated share of a Classic run's.
    const eraNote = (share) => (share ? h('div.small.muted.kvnote', { text: `Scaled so a typical run lands near ${Math.round(share * 100)}% of a Classic run's score.` }) : null);
    if (s.founding?.startEra) rows.push(h('div.kv', null, h('span', { text: `${ERA_STARTS[s.founding.startEra]?.name ?? s.founding.startEra} start` }), h('b.num', { text: `x${s.founding.eraScoreMult}` })), eraNote(s.founding.startEra !== 'classic' ? B.eraStarts[s.founding.startEra]?.scoreShare : null));
    if (s.founding?.startMode === 'takeover') rows.push(h('div.kv', null, h('span', { text: `${ERA_STARTS[s.founding.takeoverEra]?.name ?? s.founding.takeoverEra} takeover` }), h('b.num', { text: `x${s.founding.eraScoreMult}` })), eraNote(B.takeover?.scoreShare?.[s.founding.takeoverEra]));
    const reached = g.won ? sim.ambitionScore?.(s) ?? 1 : 1;
    if (reached !== 1) rows.push(h('div.kv', null, h('span', { text: 'What you were for, reached' }), h('b.num', { text: `x${reached}` })));
    rows.push(h('div.kv.sum', null, h('span', { text: 'Score' }), h('b.num', { text: fmtNum(g.score ?? run.score) })));
    const anniversary = g.reason === 'anniversary';
    // The share card: drawn once on a canvas that doubles as the preview, saved or copied from the same pixels.
    const cardData = runCardData(s, { title, score: g.score ?? run.score });
    const cardCanvas = h('canvas.go-card-img', { 'aria-label': `${cardData.company}: ${title}, score ${fmtNum(cardData.score)}` });
    const shareNote = h('span.small.muted.go-share-note', { role: 'status' });
    const shareBtn = (label, ic, run_, done, failed) => h('button.btn', { onclick: async () => {
      shareNote.textContent = '';
      try { await run_(); sfx('confirm'); shareNote.textContent = done; } catch { shareNote.textContent = failed; }
    } }, icon(ic), ` ${label}`);
    const share = h('div.go-share', null,
      cardCanvas,
      h('div.row.wrap', null,
        shareBtn('Save as image', 'save.export', () => saveRunCard(cardCanvas, cardFileName(cardData)), 'Saved to your downloads.', 'The picture could not be saved.'),
        canCopyImage() ? shareBtn('Copy image', 'save.export', () => copyRunCard(cardCanvas), 'Copied. Paste it anywhere.', 'This browser would not copy the picture. Save as image works instead.') : null,
        shareNote));
    drawRunCard(cardData, cardCanvas).catch((err) => { shareNote.textContent = err?.message ?? 'The card could not be drawn'; });
    const keep = anniversary && act ? h('button.btn.big', { onclick: () => { if (act({ type: 'keepPlaying' }).ok) sfx('confirm'); } }, icon('speed.play'), ' Keep playing') : null;
    root.replaceChildren(h(`div.go-card${g.won ? '.won' : '.lost'}${anniversary ? '.anniv' : ''}`, null,
      h('div.go-head', null,
        icon(g.won ? 'award' : 'gameover', { size: 44 }),
        h('div', null, h('h1', { text: title }), h('div.go-sub', { text: sub })),
        h('span.spacer'),
        h('div.go-score', null, h('span.small', { text: 'Score' }), h('b.num', { text: fmtNum(g.score ?? run.score) }))),
      h('div.go-body', null,
        h('div.go-left', null,
          h('div.small.muted', { text: `${s.companyName} · ${d.year}, week ${d.week}` }),
          h('div.go-stats', null,
            h('div.kv', null, h('span', { text: 'Valuation' }), h('b.num', { text: fmtMoney(run.valuation) })),
            h('div.kv', null, h('span', { text: 'Best monthly income' }), h('b.num', { text: fmtMoney(s.stats?.peakMrr ?? 0) })),
            h('div.kv', null, h('span', { text: 'Launches' }), h('b.num', { text: String(s.stats?.launches ?? 0) })),
            h('div.kv', null, h('span', { text: 'People hired' }), h('b.num', { text: String(s.stats?.hires ?? 0) }))),
          rows.length ? h('div.go-break', null, h('b', { text: 'Score breakdown' }), ...rows) : null),
        h('div.go-epi', null, h('b', { text: 'What happened next' }), ...lines)),
      share,
      h('div.go-foot', null,
        anniversary ? h('span.small.muted', { text: 'Keep playing to carry on with this company. Your anniversary score is kept.' }) : null,
        h('span.spacer'), keep,
        h('button.btn.go.big', { onclick: () => { sfx('confirm'); controls.newGame?.(); } }, icon('launch'), ' New Game'))));
    root.querySelector('.go-foot').append(moreBelow(root.firstChild));
    if (parts()) { inTwoParts(root.firstChild); putAway(); }
    root.style.display = '';
    layer.classList.add('ended');
    // The office's own labels hang outside this layer. A class on the body, because a `body:has` rule would
    // be matched again on every change anywhere in the page.
    document.body.classList.add('hitl-ended-next');
    sfx(g.won ? 'fanfare' : 'gameover');
    if (veiled) timers.push(pAfter(FADE_MS, () => { veiled = false; }));
    lines.forEach((el, i) => timers.push(pAfter(900 + i * 1100, () => { el.classList.add('in'); sfx('blip'); })));
  }

  // First how it ended and what happened next, then the score and the picture to share. The score stays in
  // the head and New Game at the foot on both.
  function inTwoParts(card) {
    const fresh = card.querySelector('.go-foot button.go');
    const turn = h('button.btn.big.go-turn', { onclick: () => { sfx('confirm'); set(card.dataset.part === 'story' ? 'score' : 'story'); } });
    function set(part) {
      card.dataset.part = part;
      const story = part === 'story';
      turn.textContent = story ? 'See the score' : 'What happened next';
      turn.classList.toggle('go', story);
      fresh.classList.toggle('go', !story);
      card.scrollTop = 0;
    }
    fresh.before(turn);
    set('story');
  }

  function update(s) {
    if (s.gameOver) {
      if (s.gameOver !== shown && !holding) show(s);
      return;
    }
    release();
    veiled = false;
    if (shown) { shown = null; root.style.display = 'none'; root.replaceChildren(); layer.classList.remove('ended'); document.body.classList.remove('hitl-ended-next'); }
  }

  return { update, el: root, get open() { return !!shown; }, get holding() { return holding; }, get veiled() { return veiled; } };
}
