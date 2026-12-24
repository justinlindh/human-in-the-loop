// Takes one scene.mjs still of a dot-com office with every model asked for after boot held back, as a busy
// machine can, and prints where the camera ended up. A camera still at height 0 means the office never built.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { startHarness } from '../../blender/checks/harness.mjs';
import { renderScene } from '../../blender/checks/scene.mjs';
import { createGame } from '../../src/sim/state.js';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

// A save loaded into a page that has built no office yet, in an era with models of its own.
const dir = makeTemp('scene-slow-');
const snapshot = join(dir, 'dotcom.json.gz');
writeFileSync(snapshot, gzipSync(JSON.stringify(createGame({ startEra: 'dotcom' }))));

const H = await startHarness({ gpu: false });
const open = H.openScene.bind(H);
H.openScene = async (...args) => {
  const r = await open(...args);
  await r.page.route(/\/models\/.*\.glb/, async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await route.continue();
  });
  return r;
};
try {
  const { errors, report } = await renderScene(H, { snapshot, size: '320x200', report: 'window.__hitlRender.view().y' });
  console.log(JSON.stringify({ height: report, errors }));
} finally {
  await H.close();
  rmSync(dir, { recursive: true, force: true });
}
