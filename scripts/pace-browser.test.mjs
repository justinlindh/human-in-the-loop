import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { missingHooks, installObservation, readPresentations, collectPresentations, summarize } from './pace-browser.js';
import { launchChromium, glMode, holdRenderLock } from './lib/gl.js';
import { SURFACES_INSTALL } from './tools/ui-surfaces.mjs';

holdRenderLock(glMode());

describe('browser pacing presentations', () => {
  let server, browser, page;
  before(async () => {
    server = await createServer({ plugins: [{
      name: 'pace-fixture', configureServer(s) {
        s.middlewares.use('/pace-fixture', (_req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end('<html><body><style>body{margin:0} .clip{height:30px;overflow:hidden} button{min-height:20px} .toasts{position:absolute;top:300px} .toast,.dtoast{min-height:20px}</style></body></html>');
        });
      },
    }], server: { port: 0 }, logLevel: 'silent' });
    await server.listen();
    ({ browser } = await launchChromium(chromium, { mode: glMode(), label: 'pace-test' }));
  });
  after(async () => { await browser?.close(); await server?.close(); });

  // A toast's text carries its glyph, so rows are found by the words the test pushed.
  const withText = (rows, words) => rows.find(r => r.text?.includes(words));
  // The toast queue advances on the presentation clock, which the UI ticks once per drawn frame; this
  // fixture draws none, so a wait for a toast to appear ticks the clock by hand, in frame-sized steps.
  const advancePresentation = (ms) => page.evaluate(async (total) => {
    const { pTick } = await import('/src/ui/pclock.js');
    for (let left = total; left > 0; left -= 50) pTick(Math.min(50, left));
  }, ms);

  async function fixture(html = '') {
    await page?.close();
    page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    await page.addInitScript(SURFACES_INSTALL);
    await page.addInitScript(installObservation);
    await page.goto(`${server.resolvedUrls.local[0]}pace-fixture`);
    await page.evaluate(({ html, reader }) => {
      document.body.insertAdjacentHTML('beforeend', html);
      window.__HITL = { state: { week: 12, era: { id: 'classic' }, officeStage: 0, chatPrompts: [], pendingDecision: { id: 'd1', eventId: 'event1' } } };
      window.__pace.start = performance.now();
      window.__pace.read = (0, eval)(`(${reader})`);
    }, { html, reader: readPresentations.toString() });
  }

  it('counts visible surfaces, clips Yak, and distinguishes reply controls from reaction totals', async () => {
    await fixture(`
      <div class="modal decision"><h2>A decision</h2><button>Accept</button></div>
      <div class="msg" data-id="c1" data-root="c1"><span class="react">3 hearts</span></div>
      <div class="msg reply" data-id="c2" data-root="c1"><div class="yprompt" data-prompt="p1"><button>Reply</button><button disabled>Unavailable</button></div></div>
      <div class="clip"><div style="height:40px"></div><div class="msg" data-id="offscreen">Hidden</div></div>
      <div style="display:none"><div class="panel"><h2>Hidden panel</h2></div></div>
      <div class="advitem" data-advice-key="cash"><button>Advice</button></div>
      <div class="needrow" data-need-key="office-move-0"><button>Office</button></div>
    `);
    const { fresh } = await page.evaluate(collectPresentations);
    assert.deepEqual(fresh.map(r => r.kind), ['decision', 'yak', 'yak', 'yak-prompt', 'advisor-prompt', 'office-prompt']);
    assert.equal(fresh.find(r => r.id === 'c1').actionable, false);
    assert.partialDeepStrictEqual(fresh.find(r => r.id === 'c2'), { actionable: true, opportunity: 'reply', replyTo: 'c1', rootId: 'c1' });
    assert.partialDeepStrictEqual(fresh.find(r => r.id === 'p1'), { chatId: 'c2', actions: ['Reply'] });
    assert(fresh.every(r => r.week === 12 && r.era === 'classic' && r.officeStage === 0 && r.origin === 'game' && r.t >= 0));
    assert.deepEqual((await page.evaluate(collectPresentations)).fresh, []);
    await page.evaluate(() => {
      const p = document.querySelector('.yprompt'); p.classList.add('done'); p.replaceChildren('You replied');
      window.__HITL.state.chatPrompts = [{ id: 'p1', resolved: { choice: 0 } }];
    });
    const after = (await page.evaluate(collectPresentations)).fresh;
    assert.partialDeepStrictEqual(after.find(r => r.id === 'p1'), { transition: 'hidden', resolution: { choice: 0 } });
    assert.partialDeepStrictEqual(after.find(r => r.id === 'c2'), { transition: 'updated', actionable: false });
  });

  it('retains toast identity through redocking and queued player origin after unrelated game events', async () => {
    await fixture();
    await page.evaluate(async () => {
      const { createToasts } = await import('/src/ui/toasts.js');
      window.testToasts = createToasts(document.body);
      // Bad toasts skip the queue, so both are on screen together.
      window.__pace.player(() => window.testToasts.push('Player confirmation', 'bad'));
      window.testToasts.push('Game warning', 'bad');
    });
    await advancePresentation(800);
    let rows = (await page.evaluate(collectPresentations)).fresh;
    assert.equal(rows.filter(r => r.kind === 'toast').length, 2);
    assert.equal(withText(rows, 'Player confirmation').origin, 'player');
    assert.equal(withText(rows, 'Game warning').origin, 'game');
    const gameId = withText(rows, 'Game warning').id;
    await page.evaluate(() => {
      window.dock = document.createElement('div'); document.body.append(window.dock);
      window.testToasts.setDock(window.dock);
    });
    rows = (await page.evaluate(collectPresentations)).fresh;
    assert.equal(rows.filter(r => r.transition === 'shown').length, 0);
    assert.deepEqual((await page.evaluate(readPresentations)).filter(r => r.kind === 'toast').map(r => r.id), [gameId]);
    await page.evaluate(() => window.testToasts.setDock(null));
    rows = (await page.evaluate(collectPresentations)).fresh;
    assert.equal(rows.filter(r => r.transition === 'shown').length, 1);
    assert.equal(rows.find(r => r.transition === 'shown').origin, 'player');
  });

  it('observes game-pushed panels and exact click follow-through without a recency heuristic', async () => {
    await fixture();
    await page.evaluate(async () => {
      const { h } = await import('/src/ui/dom.js');
      const open = title => document.body.append(h('div.panel', null, h('h2', { text: title }), h('button', { text: 'Close' })));
      const button = h('button', { onclick: () => open('Player panel'), text: 'Show me' });
      document.body.append(button); button.click(); open('Game panel');
    });
    const rows = (await page.evaluate(collectPresentations)).fresh;
    assert.equal(rows.find(r => r.id === 'Player panel').origin, 'player');
    assert.equal(rows.find(r => r.id === 'Game panel').origin, 'game');
  });

  it('includes pushed incident/call panels and the end card', async () => {
    await fixture(`
      <div class="inccard"><b>Product down</b><button>Ops</button></div>
      <div class="callgrid"><b>Everyone is working from home</b><button>Hide</button></div>
      <div class="go-card"><h1>Game over</h1><button>New Game</button></div>
    `);
    await page.evaluate(() => { window.__HITL.state.outage = { productId: 'p1', kind: 'bad_deploy' }; });
    const rows = (await page.evaluate(collectPresentations)).fresh;
    assert.deepEqual(rows.map(r => [r.kind, r.id, r.origin]), [
      ['panel', 'incident:p1:bad_deploy', 'game'],
      ['panel', 'Everyone is working from home', 'game'],
      ['card', 'Game over', 'game'],
    ]);
  });

  it('does not count held toasts until the presentation gate releases them', async () => {
    await fixture();
    await page.evaluate(async () => {
      const { createToasts } = await import('/src/ui/toasts.js');
      window.gateOpen = false;
      window.testToasts = createToasts(document.body, { canShow: () => window.gateOpen });
      window.__pace.player(() => window.testToasts.push('Queued confirmation', 'warn'));
      window.testToasts.push('Queued warning', 'warn');
    });
    await advancePresentation(800);
    assert.deepEqual((await page.evaluate(collectPresentations)).fresh, []);
    await page.evaluate(() => { window.gateOpen = true; });
    await advancePresentation(1600);
    const first = (await page.evaluate(collectPresentations)).fresh;
    assert.equal(first.length, 1);
    assert.equal(withText(first, 'Queued confirmation').origin, 'player');
    // The next one waits out the 30 seconds between queued toasts.
    await advancePresentation(30000);
    const later = (await page.evaluate(collectPresentations)).fresh.filter(r => r.transition === 'shown');
    assert.equal(later.length, 1);
    assert.equal(withText(later, 'Queued warning').origin, 'game');
  });

  it('files a launch card hold as card and counts an ask that closed unseen as missed', async () => {
    await fixture('<div class="modal launch"><h2>Planster launched!</h2><button>Nice!</button></div>');
    await page.evaluate(() => {
      const H = window.__HITL;
      H.state.pendingDecision = null; H.state.chatPrompts = [{ id: 'cp1', chatId: 'm1' }];
      H.controls = { getSpeed: () => 0 };
    });
    await page.evaluate(collectPresentations);
    await page.waitForTimeout(150);
    await page.evaluate(() => { window.__HITL.state.chatPrompts[0].resolved = { choice: null }; });
    const r = await page.evaluate(collectPresentations);
    assert.ok(r.heldBy.card > 0, JSON.stringify(r.heldBy));
    assert.equal(r.heldBy.speed0, undefined);
    assert.deepEqual(r.missed.map((m) => m.key), ['yak-prompt:cp1']);
  });

  it('reads a presented letter card as that letter and files its hold under decision', async () => {
    await fixture('<div class="modal decision letterdecision"><h2>A letter</h2><p>Is Gus open to new roles?</p><button class="mailopt">Let him talk</button><button class="mailopt">Keep him</button></div>');
    await page.evaluate(() => {
      const H = window.__HITL;
      H.state.pendingDecision = null;
      H.state.mail = [{ id: 'm9', subject: 'Is Gus open to new roles?', body: 'A recruiter writes.', options: [{ label: 'Let him talk' }, { label: 'Keep him' }] }];
      H.controls = { getSpeed: () => 0 };
    });
    const first = await page.evaluate(collectPresentations);
    // The letter landing and its card on screen: both the letter, neither a decision.
    assert.deepEqual(first.fresh.map((r) => [r.kind, r.id]), [['mail', 'm9'], ['mail', 'm9']]);
    assert.ok(first.fresh[1].text.startsWith('A letter'));
    await page.waitForTimeout(150);
    const r = await page.evaluate(collectPresentations);
    assert.ok(r.heldBy.decision > 0, JSON.stringify(r.heldBy));
    assert.equal(r.heldBy.speed0, undefined);
    await page.evaluate(() => { window.__HITL.state.mail[0].resolved = { choice: 0 }; document.querySelector('.letterdecision').remove(); });
    assert.deepEqual((await page.evaluate(collectPresentations)).missed, []);
  });

  it('counts a Yak prompt that ran out of time while on screen as expired, not missed', async () => {
    await fixture('<div class="msg reply" data-id="m1" data-root="m1"><div class="yprompt" data-prompt="cp2"><button class="yp-opt">Sure</button></div></div>');
    await page.evaluate(() => { const s = window.__HITL.state; s.pendingDecision = null; s.chatPrompts = [{ id: 'cp2', chatId: 'm1' }]; });
    await page.evaluate(collectPresentations);
    await page.evaluate(() => { window.__HITL.state.chatPrompts[0].resolved = { choice: null }; document.querySelector('.msg').remove(); });
    const r = await page.evaluate(collectPresentations);
    assert.deepEqual(r.missed, []);
    assert.deepEqual(r.expired.map((m) => m.key), ['yak-prompt:cp2']);
  });

  it('reads the new interface\'s question, news, chat line and small question', async () => {
    await fixture(`
      <div class="nx-card"><div class="nx-title"><h2>The incubator house</h2></div><button class="nx-choice">Move in</button></div>
      <div class="nx-line nx-news">Desks are in</div>
      <div class="nx-line">Morning</div>
      <div class="nx-small"><div class="nx-reply"><button class="nx-btn">Sure</button></div></div>
      <div class="nx-tip">Time is running.<button>Got it</button></div>
    `);
    await page.evaluate(() => { window.__HITL.state.chatPrompts = [{ id: 'p3', chatId: 'm3', size: 'small' }]; });
    const { fresh } = await page.evaluate(collectPresentations);
    assert.deepEqual(fresh.map((r) => r.kind).sort(), ['decision', 'toast', 'tutorial', 'yak', 'yak-prompt']);
    assert.equal(fresh.find((r) => r.kind === 'decision').id, 'd1');
    assert.equal(fresh.find((r) => r.kind === 'yak-prompt').id, 'p3');
    assert.deepEqual((await page.evaluate(collectPresentations)).fresh, []);
  });

  it('fails closed when a measurement hook is gone from the game', () => {
    assert.deepEqual(missingHooks(), []);
    const missing = missingHooks((f) => (f === 'src/ui/toasts.js' ? '' : readFileSync(f, 'utf8')));
    assert.ok(missing.length && missing.every((m) => m.includes('src/ui/toasts.js')), missing.join('\n'));
  });

  it('uses elapsed exposure and only shown transitions for rates', () => {
    assert.deepEqual(summarize([
      { kind: 'toast', sequence: 1, transition: 'shown', actionable: true, origin: 'player' },
      { kind: 'toast', sequence: 1, transition: 'hidden', actionable: true, origin: 'player' },
      { kind: 'toast', sequence: 2, transition: 'shown', actionable: false, origin: 'game' },
      { kind: 'yak', transition: 'updated', actionable: true, origin: 'game' },
    ], 120).toast, { count: 2, perMinute: 1, actionable: 1, player: 1, game: 1 });
  });
});
