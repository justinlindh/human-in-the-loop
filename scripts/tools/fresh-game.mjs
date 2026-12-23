// The game a fresh player plays (scripts/tools/fresh-player.mjs): serves a built release, drives it
// in a browser that keeps its profile, offers the player's few actions as MCP tools over HTTP, and
// records what the player cannot see. The player gets no way to run a script in the page.
import { createServer } from 'node:http';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { homedir } from 'node:os';
import { chromium } from 'playwright';
import { glArgs, glMode, rendererMatches } from '../lib/gl.js';
import { waitForBoot } from '../lib/boot.js';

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
export function actionGaps(actions) {
  const gaps = [];
  for (let i = 1; i < actions.length; i++) {
    if (actions[i].sitting === actions[i - 1].sitting) gaps.push(actions[i].running - actions[i - 1].running);
  }
  if (!gaps.length) return { actions: actions.length, median: 0, p90: 0, max: 0, over10s: 0 };
  const s = [...gaps].sort((a, b) => a - b);
  const at = (q) => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10;
  return { actions: actions.length, median: at(0.5), p90: at(0.9), max: at(1), over10s: gaps.filter((g) => g > 10).length };
}

export function toolList(touch) {
  const num = (description) => ({ type: 'number', description });
  const str = (description) => ({ type: 'string', description });
  const tool = (name, description, properties = {}, required = Object.keys(properties)) => ({ name, description, inputSchema: { type: 'object', properties, required } });
  const press = touch ? 'tap' : 'click';
  return [
    tool('look', 'Look at the screen.'),
    tool(press, `${touch ? 'Tap' : 'Click'} a point on the screen, in the picture's pixels.`, { x: num('from the left'), y: num('from the top') }),
    tool('scroll', 'Scroll at a point on the screen.', { x: num('from the left'), y: num('from the top'), dy: num('pixels down; negative scrolls up') }),
    tool('type', 'Type text into the focused field.', { text: str('what to type') }),
    tool('key', `Press one key: ${KEYS.join(', ')}.`, { key: str('the key') }),
    tool('wait', `Watch for a while (at most ${MAX_WAIT_S} seconds).`, { seconds: num('how long') }),
    tool('find', `Where a button you can already see is: give the words on it, get its position to ${press}.`, { words: str('the words on the button') }),
    tool('note', 'Write an entry in your diary. It is saved with the time and a picture of the screen.', { text: str('the entry') }),
  ];
}

export async function openGame({ dir, port, profile, screen, folder, sitting, minutes }) {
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
    });
  } catch (e) {
    server.close();
    throw e;
  }
  const page = context.pages()[0] ?? await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  const started = Date.now();
  let running = 0, last = null, wrote = 0, shots = 0;
  const sample = () => page.evaluate(() => {
    const h = window.__HITL, s = h?.state;
    if (!s) return null;
    const c = h.clock;
    const panel = [...document.querySelectorAll('.hitl .modal h2, .hitl .modal h3, .hitl .panel-head h2')]
      .find((e) => e.checkVisibility())?.textContent.trim() ?? null;
    // The title screen has a company behind it that nobody is playing.
    if (!h.playing) return { week: null, date: null, speed: 0, running: false, cash: null, seed: null, question: null, panel, over: false };
    return { week: s.week, date: document.querySelector('.hitl .date')?.innerText.replace(/\s+/g, ' ').trim() ?? null,
      speed: c.speed, running: c.speed > 0 && !c.frozen, cash: Math.round(s.cash), seed: s.seed,
      question: s.pendingDecision?.id ?? null, asks: (s.asks ?? []).map((a) => a.id), panel, over: !!s.gameOver };
  }).catch(() => null);

  const write = (file, entry) => appendFileSync(join(folder, file), `${JSON.stringify(entry)}\n`);
  // One sample at a time, so no second of running game is counted twice.
  let sampling = Promise.resolve();
  const record = () => (sampling = sampling.then(async () => {
    const s = await sample();
    const now = Date.now();
    if (last?.running) running += (now - last.at) / 1000;
    last = s && { ...s, at: now };
    if (s && now - wrote >= RECORD_EVERY_S * 1000) {
      wrote = now;
      const { running: going, ...rest } = s;
      write('recording.jsonl', { at: new Date(now).toISOString(), sitting, going, ...rest, errors: errors.splice(0) });
    }
  }));
  const timer = setInterval(record, 1000);

  const picture = async () => (await page.screenshot({ type: 'jpeg', quality: 75, scale: 'css' })).toString('base64');
  const see = async (text) => {
    const late = (Date.now() - started) / 60000 >= minutes;
    const words = [text, late && `You have been playing for over ${minutes} minutes. Take a break when it suits you: note where you are, then say goodbye and stop. The game keeps your place.`].filter(Boolean).join('\n');
    return [{ type: 'image', data: await picture(), mimeType: 'image/jpeg' }, ...(words ? [{ type: 'text', text: words }] : [])];
  };
  const inside = (x, y) => {
    if (!(x >= 0 && x < viewport.width && y >= 0 && y < viewport.height)) throw new Error(`that point is off the screen, which is ${viewport.width} by ${viewport.height}`);
  };
  const acted = async (name) => {
    await record();
    write('actions.jsonl', { at: new Date().toISOString(), sitting, action: name, week: last?.week ?? null, running: Math.round(running * 10) / 10 });
  };

  async function call(name, args = {}) {
    if (name === 'look') return see();
    if (name === 'click' || name === 'tap') {
      if ((name === 'tap') !== touch) throw new Error(`there is no ${name} on this screen`);
      inside(args.x, args.y);
      await acted(name);
      if (touch) await page.touchscreen.tap(args.x, args.y);
      else await page.mouse.click(args.x, args.y);
    } else if (name === 'scroll') {
      inside(args.x, args.y);
      await acted(name);
      await page.mouse.move(args.x, args.y);
      await page.mouse.wheel(0, Number(args.dy) || 0);
    } else if (name === 'type') {
      await acted(name);
      await page.keyboard.type(String(args.text ?? '').slice(0, 200));
    } else if (name === 'key') {
      if (!KEYS.includes(args.key)) throw new Error(`the keys are ${KEYS.join(', ')}`);
      await acted(name);
      await page.keyboard.press(args.key);
    } else if (name === 'wait') {
      await page.waitForTimeout(1000 * Math.min(MAX_WAIT_S, Math.max(0, Number(args.seconds) || 0)));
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
    } else throw new Error(`there is no ${name}`);
    await page.waitForTimeout(SETTLE_MS);
    return see();
  }

  // One JSON-RPC message of the MCP protocol; null for a notification.
  let line = Promise.resolve();
  async function rpc(m) {
    if (m.id === undefined) return null;
    const reply = (result) => ({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize') return reply({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'game', version: '1' } });
    if (m.method === 'tools/list') return reply({ tools: toolList(touch) });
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
    // The game saves as the page goes.
    await page.close({ runBeforeUnload: true }).catch(() => {});
    await new Promise((ok) => setTimeout(ok, SETTLE_MS));
    await context.close().catch(() => {});
    server.closeAllConnections();
    server.close();
  };
  try {
    await page.goto(url);
    await waitForBoot(page);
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
    close: async () => { mcp.closeAllConnections(); mcp.close(); await close(); },
  };
}
