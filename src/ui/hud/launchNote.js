// A launch without its own card leaves this under the speed keys until the player puts it away. It shows
// the newest, with a count of the ones behind it. Pressing it asks for that launch's full card.
import './launchNote.css';
import { h, setText, setHidden, toggleClass } from '../dom.js';
import { icon } from '../icons.js';
import { movers, releaseScore } from '../releaseStats.js';
import { audienceOn, verdictLine } from '../audience.js';

export const notedLaunches = (s, missed) => (s.products ?? []).filter((p) => (p.launchNote || missed?.has(p.id)) && !p.killed)
  .map((p, i) => [p, i]).sort(([a, i], [b, j]) => (b.release?.week ?? b.launchedWeek) - (a.release?.week ?? a.launchedWeek) || j - i).map(([p]) => p);

export function createLaunchNote({ open, dismiss, missed }) {
  let id = null;
  const name = h('b.hud-lnname');
  const score = h('span.hud-lnscore');
  const why = h('span.hud-lnwhy');
  const fitLine = h('span.hud-lnwhy.hud-lnfit', { hidden: true });
  const behind = h('span.hud-badge.hud-lnmore', { hidden: true });
  const word = h('b.hud-lnword');
  const moved = h('span.hud-lnmoved', { hidden: true });
  const body = h('button.hud-btn.hud-lnbody', { type: 'button', onclick: () => { const at = id; if (at && open(at)) dismiss(at); } },
    icon('launch', { size: 22 }), h('span.hud-lntext', null, h('span.hud-lnhead', null, h('span.hud-lnwhat', null, name, word), score), moved, why, fitLine));
  const close = h('button.hud-btn.hud-lnclose', { type: 'button', 'aria-label': 'Dismiss', text: '✕', onclick: () => { if (id) dismiss(id); } });
  // One press puts every waiting note away.
  let waiting = [];
  const all = h('button.hud-btn.hud-lnall', { type: 'button', hidden: true, onclick: () => { for (const at of [...waiting]) dismiss(at); } });
  const el = h('div.hud-frame.hud-launchnote', { 'data-occludes': '', hidden: true }, body, close, all, behind);
  let movedFor = '';

  function update(s) {
    const list = notedLaunches(s, missed?.());
    waiting = list.map((x) => x.id);
    setHidden(el, !list.length);
    const p = list[0];
    id = p?.id ?? null;
    if (!p) return;
    setText(name, p.name);
    const update = p.release?.before ? p.release : null;
    setText(word, update ? ` v${update.version}` : ' launched');
    setText(score, update ? releaseScore(update) : p.score.toFixed(1));
    toggleClass(score, 'hud-low', p.score < 6.5);
    // An update says what rose and fell; a launch why it scored what it did.
    const key = update ? `${p.id} ${update.week}` : '';
    if (key !== movedFor) {
      movedFor = key;
      moved.replaceChildren(...(update ? movers(update).map((m) => h(`b.${m.way}`, { text: m.text })) : []));
    }
    setHidden(moved, !moved.childElementCount);
    setText(why, update ? '' : p.scoreReason?.text ?? '');
    // Who it is for takes one line: how they took it, or that its agreed campaign never ran.
    const took = audienceOn() ? p.audienceFit : null;
    const missedAds = took?.campaign === 'noCash';
    setText(fitLine, !took ? '' : missedAds ? `${took.name} didn\u2019t run: no cash. Nothing charged.` : verdictLine(p.audience, took.met));
    toggleClass(fitLine, 'hud-low', missedAds);
    setHidden(fitLine, !took);
    setHidden(behind, list.length < 2);
    setText(behind, `+${list.length - 1}`);
    setHidden(all, list.length < 2);
    setText(all, `Clear all ${list.length}`);
  }

  return { el, update };
}
