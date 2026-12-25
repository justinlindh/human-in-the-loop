// The game a fresh player plays (scripts/tools/fresh-player.mjs): serves a built release, drives it
// in a browser that keeps its profile, offers the player's few actions as MCP tools over HTTP, and
// records what the player cannot see. The player gets no way to run a script in the page.
import { createServer } from 'node:http';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { homedir } from 'node:os';
import { chromium } from 'playwright';
import { PAGE_LOAD_TIMEOUT, glArgs, glMode, rendererMatches } from '../lib/gl.js';
import { waitForBoot } from '../lib/boot.js';
import { FROM } from './fresh-words.mjs';
import { HUMAN, WHY, actSeconds, goneLine, reader, readSeconds, scanPage, stillUnread, transients } from './fresh-human.mjs';

// The actions that put a hand on the game, which a human-time player takes time over and gives a
// reason for.
const HANDS = ['click', 'tap', 'scroll', 'type', 'key'];

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};
export const SCREENS = {
  desktop: { viewport: { width: 1280, height: 800 }, touch: false },
  phone: { viewport: { width: 390, height: 844 }, touch: true },
};
const KEYS = ['Enter', 'Escape', 'Backspace', 'Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const MAX_WAIT_S = 30;
const SETTLE_MS = 700;
const RECORD_EVERY_S = 5;

export function serveDir(dir, port) {
  const server = createServer((req, res) => {
    let path;
    try { path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { res.writeHead(400).end(); return; }
    let file = join(dir, path);
    if (file !== dir && !file.startsWith(dir + sep)) { res.writeHead(403).end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', () => ok(server)); });
}

// Game seconds between two actions of the player: the clock runs while they think, and past
// 10 seconds what they call boring or missed may be the clock's doing.
// Time the player spent watching (`wait`) is left out, and a new session of theirs starts afresh.
export function actionGaps(entries) {
  const gaps = [];
  let previous = null, waited = 0, actions = 0;
  for (const a of entries) {
    if (a.action === 'wait') { waited += a.waited; continue; }
    if (a.action === 'session') { previous = null; waited = 0; continue; }
    actions++;
    if (previous?.sitting === a.sitting) gaps.push(Math.max(0, a.running - previous.running - waited));
    previous = a;
    waited = 0;
  }
  if (!gaps.length) return { actions, median: 0, p90: 0, max: 0, over10s: 0 };
  const s = [...gaps].sort((a, b) => a - b);
  const at = (q) => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10;
  return { actions, median: at(0.5), p90: at(0.9), max: at(1), over10s: gaps.filter((g) => g > 10).length };
}

const OVER = `${FROM} the sitting is over. Say what you made of it, and stop.`;
const PUT_DOWN = `${FROM} before you go on, write in your diary (note) what you want to remember, where you are, what you were about to do and what you think so far. Then reply only "ok" and stop. You will carry straight on from your diary.`;
// Actions a player still gets after being told to stop, and how long after time is up.
const PUT_DOWN_ACTIONS = 4;
const OVER_AFTER_MIN = 2;

// What the player is told and allowed as their time runs out, or their memory is about to be put down.
export function limits({ elapsedMin, minutes, putDown, since }) {
  if (elapsedMin >= minutes + OVER_AFTER_MIN) return { refuse: OVER };
  if (elapsedMin >= minutes) return { say: `${FROM} your ${minutes} minutes are up. Write your last diary entry now, then say what you made of this sitting and stop. The game keeps your place.` };
  if (!putDown) return {};
  return since >= PUT_DOWN_ACTIONS ? { refuse: PUT_DOWN } : { say: PUT_DOWN };
}

// Whether a game has ended, from each look at it in turn or from an earlier sitting's record. Once
// seen, it stays: the end screen's buttons lead to a title or a game that is not over.
export function endingSeen(recording = []) {
  let ended = recording.some((r) => r.over);
  return (sample) => (ended ||= !!sample?.over);
}

// What the game is asking, by the names its events and prompts go by. Read in the page, so it
// stands alone.
export function openQuestions(state) {
  return {
    question: state.pendingDecision?.eventId ?? null,
    asks: (state.asks ?? []).map((a) => a.ref?.eventId ?? a.ref?.promptTemplate ?? a.ref?.template ?? a.kind),
  };
}

export function toolList(touch, human = false) {
  const num = (description) => ({ type: 'number', description });
  const str = (description) => ({ type: 'string', description });
  const why = { type: 'string', enum: Object.keys(WHY), description: `why you are doing this: ${Object.entries(WHY).map(([k, v]) => `${k} (${v})`).join(', ')}` };
  const tool = (name, description, properties = {}, required = Object.keys(properties)) => {
    const all = human && HANDS.includes(name) ? { ...properties, why } : properties;
    return { name, description, inputSchema: { type: 'object', properties: all, required: all === properties ? required : [...required, 'why'] } };
  };
  const press = touch ? 'tap' : 'click';
  return [
    tool('look', 'Look at the screen.'),
    tool(press, `${touch ? 'Tap' : 'Click'} a point on the screen, in the picture's pixels.`, { x: num('from the left'), y: num('from the top') }),
    tool('scroll', 'Scroll at a point on the screen.', { x: num('from the left'), y: num('from the top'), dy: num('pixels down; negative scrolls up') }),
    tool('type', 'Type text into the focused field.', { text: str('what to type') }),
    tool('key', `Press one key: ${KEYS.join(', ')}.`, { key: str('the key') }),
    tool('wait', human ? `Watch until something new opens or is announced, at most ${HUMAN.maxWaitS} seconds.` : `Watch for a while (at most ${MAX_WAIT_S} seconds).`, { seconds: num('how long') }),
    tool('find', `Where a button you can already see is: give the words on it, get its position to ${press}.`, { words: str('the words on the button') }),
    tool('note', 'Write an entry in your diary. It is saved with the time and a picture of the screen.', { text: str('the entry') }),
  ];
}

const entriesOf = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) : []);

export async function openGame({ dir, port, profile, screen, folder, sitting, minutes, human = false }) {
  const { viewport, touch } = SCREENS[screen];
  const server = await serveDir(dir, port);
  const tmp = process.env.HITL_BROWSER_TMP || join(homedir(), '.cache/hitl-ci/browser-tmp');
  mkdirSync(tmp, { recursive: true });
  mkdirSync(join(folder, 'shots'), { recursive: true });
  const mode = glMode();
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1, serviceWorkers: 'block',
      args: glArgs(mode), env: { ...process.env, TMPDIR: tmp },
      // The launcher closes the browser itself on a signal, so the game saves first.
      handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
    });
  } catch (e) {
    server.close();
    throw e;
  }
  const page = context.pages()[0] ?? await context.newPage();
  page.setDefaultNavigationTimeout(PAGE_LOAD_TIMEOUT);
  await page.addInitScript(`window.__openQuestions = ${openQuestions}`);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  const started = Date.now();
  // A human-time player's clock: the seconds the page has been run for, carried over sittings.
  const humanLog = join(folder, 'human.jsonl');
  let play = human ? (entriesOf(humanLog).findLast((e) => e.kind === 'step')?.t ?? 0) : 0;
  const playAtStart = play;
  const elapsedMin = () => (human ? (play - playAtStart) / 60 : (Date.now() - started) / 60000);
  const words = reader(), going = transients();
  let unread = 0;
  let running = 0, last = null, wrote = 0, shots = 0;
  const sample = () => page.evaluate(() => {
    const h = window.__HITL, s = h?.state;
    if (!s) return null;
    const c = h.clock;
    const panel = [...document.querySelectorAll('.hitl .modal h2, .hitl .modal h3, .hitl .panel-head h2')]
      .find((e) => e.checkVisibility())?.textContent.trim() ?? null;
    // The title screen has a company behind it that nobody is playing.
    if (!h.playing) return { week: null, date: null, speed: 0, running: false, cash: null, seed: null, question: null, panel, over: false };
    return { week: s.week, date: document.querySelector('.hitl :is(.date, .hud-date)')?.innerText.replace(/\s+/g, ' ').trim() ?? null,
      era: s.era?.id ?? null, speed: c.speed, running: c.speed > 0 && !c.frozen, cash: Math.round(s.cash), seed: s.seed,
      ...window.__openQuestions(s), panel, busy: c.busy, over: !!s.gameOver };
  }).catch(() => null);

  const write = (file, entry) => appendFileSync(join(folder, file), `${JSON.stringify(entry)}\n`);
  // One sample at a time, so no second of running game is counted twice.
  let sampling = Promise.resolve();
  const recorded = join(folder, 'recording.jsonl');
  const ending = endingSeen(entriesOf(recorded));
  // `ran`: the play seconds since the last look, for a human-time player; else the wall clock counts.
  const record = (ran) => (sampling = sampling.then(async () => {
    const s = await sample();
    const now = human ? play * 1000 : Date.now();
    if (human) { if (s?.running) running += ran ?? 0; }
    else if (last?.running) running += (now - last.at) / 1000;
    last = s && { ...s, at: now };
    // The first look that sees the ending is written at once, so a later sitting knows it too.
    const before = ending();
    if (ending(s) && !before) wrote = 0;
    if (s && now - wrote >= RECORD_EVERY_S * 1000) {
      wrote = now;
      const { running: going, ...rest } = s;
      write('recording.jsonl', { at: new Date().toISOString(), sitting, ...(human ? { t: Math.round(play * 10) / 10 } : {}), going, ...rest, errors: errors.splice(0) });
    }
    return s;
  }));
  const timer = human ? null : setInterval(record, 1000);

  const scan = () => page.evaluate(scanPage).catch(() => ({ lines: [], items: [], menu: false, losing: [] }));
  const at = () => Math.round(play * 10) / 10;
  const gone = (items, pictured) => { for (const g of going.seen(items, at(), pictured)) write('human.jsonl', goneLine(g, sitting)); };
  // Runs the game for `seconds` of the player's time, a step at a time. `watching` player sees what
  // goes by; `until` ends it early; `acted` marks the first step after the player's hand.
  async function advance(seconds, { watching = false, acted = false, until } = {}) {
    let done = 0;
    while (done < seconds - 1e-6) {
      const dt = Math.min(HUMAN.stepS, seconds - done);
      await page.clock.runFor(Math.round(dt * 1000));
      done += dt;
      play += dt;
      const s = await record(dt);
      const now = await scan();
      gone(now.items, watching);
      write('human.jsonl', { kind: 'step', sitting, t: at(), dt: Math.round(dt * 1000) / 1000, era: s?.week == null ? null : s.era, speed: s?.speed ?? 0, going: !!s?.running, menu: now.menu, watching, acted: acted && done <= dt, losing: now.losing.length });
      if (until && await until()) break;
    }
    return done;
  }

  const picture = async () => (await page.screenshot({ type: 'jpeg', quality: 75, scale: 'css' })).toString('base64');
  // What is open and can be pressed, with the ticking numbers left out: while it stays the same, a
  // person would be looking at the same screen, and the player is told so instead of sent a picture.
  const layout = () => page.evaluate(() => [...document.querySelectorAll('.hitl :is(button, [role=button], input, select, h1, h2, h3, .modal, .panel, .panel-body, .toasts > *)')]
    .filter((e) => e.checkVisibility() && !e.closest('.chat'))
    .map((e) => `${e.className}|${e.disabled ? 'off' : ''}|${e.matches('.panel-body') ? e.scrollTop : `${e.innerText ?? ''}${e.value ?? ''}`.replace(/[\d.,]+/g, '#')}`)
    .join('\n'));
  const topBar = () => page.evaluate(() => [...document.querySelectorAll('.hitl .chip, .hitl .hud-top > *, .hitl .hud-stopped')]
    .filter((e) => e.checkVisibility()).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).join(' · '));
  let shown = null, putDown = false, since = 0, held = null;
  const pictured = new Set();
  const see = async ({ look = false } = {}) => {
    const now = await layout();
    const onScreen = human ? await scan() : null;
    // A person sees a new bubble too, which opens nothing.
    const news = !!onScreen?.items.some((i) => !pictured.has(i.text));
    if (!look && !news && now === shown) return [{ type: 'text', text: `Nothing new has opened. ${await topBar()}\nUse look to see the screen.` }];
    shown = now;
    const data = await picture();
    if (human) {
      unread += words.screen(onScreen.lines);
      for (const i of onScreen.items) pictured.add(i.text);
      gone(onScreen.items, true);
    }
    return [{ type: 'image', data, mimeType: 'image/jpeg' }];
  };
  // The game stands still while the player is writing up: from the moment they are asked to until a
  // session that can play again makes its first call. The speed kept is the one before the first stop.
  // A human-time player's game stands still between calls as it is.
  const hold = async () => {
    if (human) return;
    const speed = await page.evaluate(() => { const h = window.__HITL; const now = h.clock.speed; h.setSpeed(0); return now; });
    held ??= speed;
  };
  const carryOn = async () => {
    if (held === null) return;
    const speed = held;
    held = null;
    await page.evaluate((k) => window.__HITL.setSpeed(k), speed);
  };
  const inside = (x, y) => {
    if (!(x >= 0 && x < viewport.width && y >= 0 && y < viewport.height)) throw new Error(`that point is off the screen, which is ${viewport.width} by ${viewport.height}`);
  };
  const acted = async (name, extra = {}) => {
    if (!human) await record();
    write('actions.jsonl', { at: new Date().toISOString(), sitting, action: name, week: last?.week ?? null, running: Math.round(running * 10) / 10, ...extra });
  };

  // What the player is aiming at: the thing under the pointer, and the cards and menus that are open.
  const aim = (x, y) => page.evaluate(([px, py]) => {
    const words = (e) => (e?.textContent ?? '').replace(/[\d.,]+/g, '#').replace(/\s+/g, ' ').trim();
    const open = [...document.querySelectorAll('.hitl .modal :is(h1, h2, h3)')].filter((e) => e.checkVisibility()).map(words).join('|');
    const under = px == null ? '' : words(document.elementFromPoint(px, py)?.closest('button, a, [role=button], input, select, label, summary'));
    return `${open}\n${under}`;
  }, [x ?? null, y ?? null]);

  function check(name, args) {
    if ((name === 'click' || name === 'tap') && (name === 'tap') !== touch) throw new Error(`there is no ${name} on this screen`);
    if (name === 'click' || name === 'tap' || name === 'scroll') inside(args.x, args.y);
    if (name === 'key' && !KEYS.includes(args.key)) throw new Error(`the keys are ${KEYS.join(', ')}`);
    if (human && !WHY[args.why]) throw new Error(`say why: ${Object.keys(WHY).join(', ')}`);
  }

  // What the pacing report keeps of a press: why, and the time its reading took.
  const spent = async (words, why, beaten) => {
    const s = await sample();
    write('human.jsonl', { kind: 'act', sitting, t: at(), era: s?.week == null ? null : s.era, why, read: readSeconds(words), ...(beaten ? { beaten } : {}) });
  };

  // A hand on the game. A human-time player first takes the time to read what is new, decide and get
  // there, and the game runs meanwhile: what they aimed at may be gone by then.
  async function hand(name, args) {
    check(name, args);
    const read = unread;
    if (human) {
      const spot = name === 'click' || name === 'tap' ? [args.x, args.y] : [];
      const before = await aim(...spot);
      unread = 0;
      await advance(actSeconds(read));
      if (await aim(...spot) !== before) {
        await acted('beaten', { why: args.why, words: read });
        await spent(read, args.why, true);
        return [{ type: 'text', text: 'Before you got there, the screen changed, so you did not do it. This is what is there now.' }, ...await see({ look: true })];
      }
    }
    await acted(name, human ? { why: args.why, words: read } : {});
    if (human) await spent(read, args.why);
    if (name === 'click' || name === 'tap') {
      if (touch) await page.touchscreen.tap(args.x, args.y);
      else await page.mouse.click(args.x, args.y);
    } else if (name === 'scroll') {
      await page.mouse.move(args.x, args.y);
      await page.mouse.wheel(0, Number(args.dy) || 0);
    } else if (name === 'type') await page.keyboard.type(String(args.text ?? '').slice(0, 200));
    else await page.keyboard.press(args.key);
    if (human) await advance(HUMAN.settleS, { acted: true });
    else await page.waitForTimeout(SETTLE_MS);
    return see();
  }

  async function call(name, args = {}) {
    const limit = limits({ elapsedMin: elapsedMin(), minutes, putDown, since });
    const stopping = !!(limit.say || limit.refuse);
    await (stopping ? hold() : carryOn());
    if (name !== 'note') {
      if (limit.refuse) return [{ type: 'text', text: limit.refuse }];
      if (putDown) since++;
    }
    const out = await act(name, args);
    // Their action may have set the clock going.
    if (stopping) await hold();
    return limit.say ? [...out, { type: 'text', text: limit.say }] : out;
  }

  async function act(name, args) {
    if (name === 'look') return see({ look: true });
    if (HANDS.includes(name)) return hand(name, args);
    if (name === 'wait') {
      await record();
      const from = running;
      const seconds = Math.max(0, Number(args.seconds) || 0);
      if (human) {
        // Watching ends when something opens or is announced.
        const before = await layout();
        const watched = await advance(Math.min(HUMAN.maxWaitS, seconds), { watching: true, until: async () => await layout() !== before });
        unread = stillUnread(unread, watched);
      } else {
        await page.waitForTimeout(1000 * Math.min(MAX_WAIT_S, seconds));
        await record();
      }
      write('actions.jsonl', { at: new Date().toISOString(), sitting, action: 'wait', waited: Math.round((running - from) * 10) / 10 });
      return see();
    } else if (name === 'find') {
      const want = String(args.words ?? '').trim().toLowerCase();
      if (want.length < 2) throw new Error('give the words on the button');
      const found = await page.evaluate((w) => [...document.querySelectorAll('button, a, [role=button], input, select, label, summary')]
        .filter((e) => `${e.innerText || e.value || ''}`.toLowerCase().includes(w) && e.checkVisibility())
        .flatMap((e) => {
          const r = e.getBoundingClientRect();
          const x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2);
          return e.contains(document.elementFromPoint(x, y)) ? [`"${(e.innerText || e.value).trim().replace(/\s+/g, ' ').slice(0, 60)}" at x=${x}, y=${y}`] : [];
        }).slice(0, 8), want);
      return [{ type: 'text', text: found.length ? found.join('\n') : 'Nothing you can press on the screen says that.' }];
    } else if (name === 'note') {
      const text = String(args.text ?? '').trim();
      const shot = `shots/${sitting}-${String(++shots).padStart(3, '0')}.jpg`;
      await page.screenshot({ type: 'jpeg', quality: 75, scale: 'css', path: join(folder, shot) });
      const s = await sample();
      const when = [new Date().toISOString(), s?.date ?? (s?.week == null ? 'not started' : `week ${s.week}`)].join(', ');
      appendFileSync(join(folder, 'diary.md'), `- ${when}: ${text.replace(/\n+/g, ' ')} ([picture](${shot}))\n`);
      return [{ type: 'text', text: 'Saved.' }];
    }
    throw new Error(`there is no ${name}`);
  }

  // One JSON-RPC message of the MCP protocol; null for a notification.
  let line = Promise.resolve();
  async function rpc(m) {
    if (m.id === undefined) return null;
    const reply = (result) => ({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize') return reply({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'game', version: '1' } });
    if (m.method === 'tools/list') return reply({ tools: toolList(touch, human) });
    if (m.method === 'tools/call') {
      const run = line.then(() => call(m.params.name, m.params.arguments));
      line = run.catch(() => {});
      try { return reply({ content: await run }); }
      catch (e) { return reply({ content: [{ type: 'text', text: e.message.split('\n')[0] }], isError: true }); }
    }
    return reply({});
  }

  const url = `http://127.0.0.1:${port}/?quality=low`;
  // Both the signal handler and the sitting's own end wait for the one closing.
  let closing = null;
  const close = () => (closing ??= shut());
  const shut = async () => {
    clearInterval(timer);
    await sampling;
    // The page's own clock runs again, so that what it does on leaving is done.
    if (human) await page.clock.resume().catch(() => {});
    // The game saves as the page goes.
    await page.close({ runBeforeUnload: true }).catch(() => {});
    await new Promise((ok) => setTimeout(ok, SETTLE_MS));
    await context.close().catch(() => {});
    server.closeAllConnections();
    server.close();
  };
  try {
    // Every timer and frame of the game runs on a clock this file holds, for a human-time player.
    if (human) await page.clock.install();
    await page.goto(url);
    await waitForBoot(page);
    if (human) await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    const renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
    });
    if (!rendererMatches(mode, renderer)) throw new Error(`asked for the GPU but got ${renderer ?? 'no WebGL2'}`);
  } catch (e) {
    await close();
    throw e;
  }

  const mcp = createServer((req, res) => {
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', async () => {
      let out;
      try { out = await rpc(JSON.parse(body)); } catch { res.writeHead(400).end(); return; }
      if (!out) { res.writeHead(202).end(); return; }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    });
  });
  await new Promise((ok) => mcp.listen(0, '127.0.0.1', ok));

  return {
    url,
    mcpUrl: `http://127.0.0.1:${mcp.address().port}/`,
    call,
    // The player's memory is getting large: ask them to write it down and stop. The game stops once
    // the call they are in the middle of is done.
    putDown: () => { putDown = true; line = line.then(hold).catch(() => {}); },
    // A new session carries on: it has seen nothing yet.
    pickUp: async () => {
      putDown = false;
      since = 0;
      shown = null;
      await hold();
      write('actions.jsonl', { at: new Date().toISOString(), sitting, action: 'session' });
    },
    timeUp: () => elapsedMin() >= minutes,
    // The minutes of this sitting as the player lived them.
    playMinutes: () => elapsedMin(),
    over: async () => { await record(); return ending(); },
    close: async () => { mcp.closeAllConnections(); mcp.close(); await close(); },
  };
}
