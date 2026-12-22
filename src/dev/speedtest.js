// The hidden speed test (?speedtest): plays fixed mock scenes at Low and High in a frame of its own,
// times the frames that are drawn and shows a plain-text result to copy. Nothing is sent anywhere,
// and the text holds only the graphics chip, the screen's size and the timings.
import { glRendererName } from '../quality.js';

const SCENES = ['garage', 'floor', 'hq'];
const QUALITIES = ['low', 'high'];
const LOAD_LIMIT_MS = 60000;
const SETTLE_MS = 3000;
const MEASURE_MS = 6000;
const NAMES = { garage: 'Garage', floor: 'Office floor', hq: 'HQ', low: 'Low', high: 'High' };

export const runs = () => QUALITIES.flatMap((quality) => SCENES.map((scene) => ({ scene, quality })));

// Frame times in ms: the typical one, the slow one that 1 frame in 20 exceeds, and frames a second.
export function summarize(intervals) {
  if (!intervals.length) return null;
  const sorted = [...intervals].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const total = sorted.reduce((s, v) => s + v, 0);
  return { frames: sorted.length, typical: at(0.5), slow: at(0.95), fps: (1000 * sorted.length) / total };
}

export function reportText({ version, chip, screen, window: page, ratio, refresh, results }) {
  const lines = [
    'Human in the Loop speed test',
    `Version: ${version}`,
    `Graphics: ${chip ?? 'not reported'}`,
    `Screen: ${screen}, page ${page}, pixel ratio ${ratio}`,
    `Screen refresh: ${refresh ? `about ${Math.round(refresh)} a second` : 'not measured'}`,
    '',
  ];
  for (const r of results) {
    const name = `${NAMES[r.scene]}, ${NAMES[r.quality]}:`.padEnd(20);
    if (r.stats) {
      const { typical, slow, fps } = r.stats;
      lines.push(`${name} ${fps.toFixed(0)} frames a second; frame ${typical.toFixed(1)} ms, slow ${slow.toFixed(1)} ms; drawn at ${r.drawnAt}`);
    } else lines.push(`${name} ${r.error}`);
  }
  return lines.join('\n');
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function refreshRate() {
  const gaps = [];
  let last = await frame();
  for (let i = 0; i < 30; i++) {
    const now = await frame();
    gaps.push(now - last);
    last = now;
  }
  return 1000 / summarize(gaps).typical;
}

async function runOne({ scene, quality }, stage, status) {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:none';
  // The frame caps stay off so a frame takes as long as the device needs for it.
  iframe.src = `${location.pathname}?mock=${scene}&quality=${quality}&seed=1&framecap=off`;
  stage.appendChild(iframe);
  try {
    let lost = false;
    let hidden = document.hidden;
    const onHide = () => { hidden ||= document.hidden; };
    document.addEventListener('visibilitychange', onHide);
    try {
      const started = performance.now();
      for (;;) {
        await frame();
        const win = iframe.contentWindow;
        if (win.__HITL_BOOT_ERROR) return { error: 'did not start' };
        if (win.__HITL_READY && win.__HITL) break;
        if (performance.now() - started > LOAD_LIMIT_MS) return { error: 'did not load within a minute' };
      }
      const win = iframe.contentWindow;
      const canvas = win.document.getElementById('scene');
      canvas.addEventListener('webglcontextlost', () => { lost = true; });
      const settled = performance.now() + SETTLE_MS;
      while (performance.now() < settled) await frame();
      status(`${NAMES[scene]}, ${NAMES[quality]}: timing`);
      const intervals = [];
      let draws = win.__HITL.clock.draws;
      let last = await frame();
      const end = last + MEASURE_MS;
      let now = last;
      while (now < end && !lost) {
        now = await frame();
        const d = win.__HITL.clock.draws;
        if (d !== draws) {
          intervals.push(now - last);
          last = now;
          draws = d;
        }
      }
      if (lost) return { error: 'the graphics stopped (the device ran out of room)' };
      if (hidden) return { error: 'not timed: the page was left while it ran' };
      const stats = summarize(intervals);
      return stats ? { stats, drawnAt: `${canvas.width}x${canvas.height}` } : { error: 'no frames were drawn' };
    } finally {
      document.removeEventListener('visibilitychange', onHide);
    }
  } finally {
    iframe.remove();
  }
}

const el = (tag, css, text) => {
  const node = document.createElement(tag);
  if (css) node.style.cssText = css;
  if (text) node.textContent = text;
  return node;
};

const BUTTON = 'min-height:48px;min-width:160px;margin:8px 8px 8px 0;border:0;border-radius:12px;background:#35c48b;color:#0c2b1f;font:600 17px system-ui,sans-serif;cursor:pointer';

async function copy(area) {
  try {
    await navigator.clipboard.writeText(area.value);
    return true;
  } catch {
    area.select();
    return document.execCommand('copy');
  }
}

export function runSpeedTest() {
  const root = el('div', 'position:fixed;inset:0;overflow:auto;background:#efe6d6;color:#2a2630;font:17px/1.45 system-ui,sans-serif');
  const page = el('div', 'max-width:720px;margin:0 auto;padding:24px');
  page.append(
    el('h1', 'font-size:22px;margin:0 0 12px', 'Speed test'),
    el('p', '', 'This may warm up your device. It plays a few scenes from the game for about a minute, then shows how fast they ran.'),
    el('p', '', 'Keep this page in front while it runs. Nothing is sent anywhere.'),
  );
  const start = el('button', BUTTON, 'Start');
  page.appendChild(start);
  root.appendChild(page);
  document.body.replaceChildren(root);

  start.addEventListener('click', async () => {
    start.disabled = true;
    // A phone that dims or locks its screen part way would spoil the run.
    const awake = await navigator.wakeLock?.request('screen').catch(() => null);
    const chip = glRendererName();
    const refresh = await refreshRate();
    const stage = el('div', 'position:fixed;inset:0;background:#2a2630');
    const banner = el('div', 'position:fixed;left:0;right:0;top:0;z-index:1;padding:8px 12px;background:#2a2630;color:#fffaf0;font:600 15px system-ui,sans-serif;text-align:center');
    stage.appendChild(banner);
    document.body.appendChild(stage);
    const list = runs();
    const results = [];
    for (const [i, run] of list.entries()) {
      const status = (text) => { banner.textContent = `${i + 1} of ${list.length}. ${text}`; };
      status(`${NAMES[run.scene]}, ${NAMES[run.quality]}: loading`);
      results.push({ ...run, ...await runOne(run, stage, status) });
    }
    stage.remove();
    awake?.release().catch(() => {});

    const text = reportText({
      version: __HITL_VERSION__,
      chip,
      screen: `${screen.width}x${screen.height}`,
      window: `${innerWidth}x${innerHeight}`,
      ratio: Math.round(devicePixelRatio * 100) / 100,
      refresh,
      results,
    });
    const area = el('textarea', 'box-sizing:border-box;width:100%;height:420px;margin-top:8px;padding:12px;font:13px/1.5 monospace;white-space:pre-wrap;border:1px solid #b9ad99;border-radius:8px;background:#fffaf0;color:#2a2630');
    area.readOnly = true;
    area.value = text;
    const button = el('button', BUTTON, 'Copy result');
    button.addEventListener('click', async () => { button.textContent = await copy(area) ? 'Copied' : 'Select the text and copy it'; });
    page.replaceChildren(el('h1', 'font-size:22px;margin:0 0 12px', 'Speed test: done'), button, area);
  }, { once: true });
  window.__HITL_READY = true;
}
