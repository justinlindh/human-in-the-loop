// What a smash leaves of the printer, for a wreck nobody saw made (src/render/printer.js): the game's own
// four blows on a bare floor, played here so the game doesn't have to.
//   node blender/props/printer-left.mjs           writes src/render/printer-left.js
//   node blender/props/printer-left.mjs --check   exits 1 when that file no longer matches
// Run it after changing the printer model, its parts list or the blows.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const at = (p) => import(`file://${join(ROOT, p)}`);
const args = process.argv.slice(2), odd = args.filter((a) => a !== '--check');
if (odd.length) { console.error(`printer-left: unknown argument ${odd.join(' ')}; the only one is --check`); process.exit(2); }

const SCALE = 1.2;                           // as the wreck stands in the office
const FROM = [0.75, 0, 0.6];                 // where the batter stands
const GAPS = [0.8, 1.7, 1, 6];               // seconds of falling after each blow
const KEEP = 0.95;                           // metres from the middle past which a part is not kept
const DT = 1 / 60, NEAR = 0.002;             // the difference --check lets pass, in metres and in quaternion terms

const THREE = await at('node_modules/three/build/three.module.js');
const { createRuntime } = await at('scripts/studio/runtime.mjs');
const { createMockSim } = await at('src/dev/mockSim.js');
await createRuntime({ state: createMockSim({ scenario: 'garage' }).state, quality: 'high' });   // loads the models
const { createPhysics } = await at('src/render/physics.js');
const { createParts } = await at('src/render/parts.js');
const { printerInParts, strikePrinter } = await at('src/render/printer.js');

let seed = 1261;      // a smash that keeps every part near, so the wreck takes little floor
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const world = createPhysics(), root = new THREE.Group(), { boxes, spec } = printerInParts({ screen: null });
root.scale.setScalar(SCALE);
const parts = createParts({ root, spec, boxes, world, rnd });
GAPS.forEach((gap, i) => {
  strikePrinter(parts, root, i, new THREE.Vector3(...FROM));
  for (let t = 0; t < gap; t += DT) { world.update(DT); parts.update(DT); }
});
const awake = [...parts.parts.values()].filter((p) => p.body && !p.body.asleep).map((p) => p.name);
if (awake.length) console.warn(`printer-left: still moving at the end: ${awake.join(', ')}`);
const left = {};
for (const p of parts.parts.values()) {
  const c = parts.where(p), pos = new THREE.Vector3(), q = new THREE.Quaternion();
  if (Math.hypot(c.x, c.z) > KEEP) continue;
  p.matrix.decompose(pos, q, new THREE.Vector3());
  left[p.name] = [...pos.toArray(), ...q.toArray()].map((v) => +v.toFixed(4) || 0);
}
const file = join(ROOT, 'src/render/printer-left.js');
if (args.includes('--check')) {
  const has = (await import(`file://${file}`)).default, names = new Set([...Object.keys(left), ...Object.keys(has)]);
  const wrong = [...names].filter((n) => !left[n] || !has[n] || left[n].some((v, i) => Math.abs(v - has[n][i]) > NEAR));
  console.log(wrong.length ? `printer-left: out of date for ${wrong.join(', ')}: run node blender/props/printer-left.mjs` : `printer-left: ${names.size} parts are up to date`);
  process.exit(wrong.length ? 1 : 0);
}
writeFileSync(file, `// Written by blender/props/printer-left.mjs: part name -> where it lies in the printer's frame, as x, y, z
// and a quaternion.
export default {
${Object.entries(left).map(([n, v]) => `  ${n}: [${v.join(', ')}],`).join('\n')}
};
`);
console.log(`printer-left: wrote ${Object.keys(left).length} parts; gone: ${[...parts.parts.keys()].filter((n) => !left[n]).join(', ') || 'none'}; ${readFileSync(file, 'utf8').length} bytes`);
process.exit(0);
