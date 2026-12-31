import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The graduation cap on every hairstyle and hat, on the studio engine in a process of its own.
const ROOT = resolve(__dirname, '../..');
function script() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createGame } = await at('src/sim/index.js');
  await createRuntime({ state: createGame({ seed: 7 }), quality: 'medium' });
  const { createCharacter } = await at('src/render/character.js');
  const { CAP_LANDED, CAP_ON, putOnCap } = await at('src/render/training-props.js');
  const THREE = await import('three');
  const FOOT = 0.004;   // the peak of somebody's own cap comes out right at the band's foot, and shows under it
  const PONYTAIL = 3, m = new THREE.Matrix4(), back = new THREE.Matrix4(), v = new THREE.Vector3(), rows = [];
  // How far hair or a hat comes out through the side of the band, in metres. A ponytail hangs out behind.
  const out = (c, cap, hair) => {
    c.root.updateMatrixWorld(true);
    const band = cap.children[0], { radiusTop, radiusBottom, height } = band.geometry.parameters, head = c.head.matrixWorld.clone().invert();
    back.copy(band.matrixWorld).invert();
    let most = 0;
    c.head.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      for (let p = o; p; p = p.parent) if (p === cap) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        if (hair === PONYTAIL && v.fromBufferAttribute(pos, i).applyMatrix4(m.multiplyMatrices(head, o.matrixWorld)).z < -0.2) continue;
        v.fromBufferAttribute(pos, i).applyMatrix4(m.multiplyMatrices(back, o.matrixWorld));
        if (v.y > height / 2 || v.y < FOOT - height / 2) continue;
        most = Math.max(most, (Math.hypot(v.x, v.z) - radiusBottom - (radiusTop - radiusBottom) * (v.y / height + 0.5)) * cap.scale.x * band.scale.x);
      }
    });
    return most;
  };
  for (const accessory of ['none', 'headphones', 'glasses', 'beanie', 'cap']) for (let hair = 0; hair < 20; hair++) {
    const c = createCharacter({ skin: 1, hair, style: hair, hairColor: '#3a2a20', shirt: '#4a6fa5', pants: '#333333', accessory, build: 1 }, '#888888', { seed: 'a', rng: () => 0.5 });
    c.update(1 / 30);
    const cap = putOnCap(c), on = (cap.rotation.set(...CAP_ON), out(c, cap, hair)), landed = (cap.rotation.set(...CAP_LANDED), out(c, cap, hair));
    let top = -9;
    c.head.traverse((o) => { if (o.isMesh && o.visible && o.parent !== cap) top = Math.max(top, new THREE.Box3().setFromObject(o).max.y); });
    rows.push({ accessory, hair, on, landed, wide: cap.children[0].scale.x, up: cap.getWorldPosition(v).y - top });
  }
  console.log('@@' + JSON.stringify(rows));
  process.exit(0);`;
}

describe('the graduation cap', () => {
  let rows;
  beforeAll(() => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script()], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
    rows = JSON.parse(r.stdout.split('\n').find((l) => l.startsWith('@@'))?.slice(2) ?? (() => { throw new Error(r.stderr.slice(-2000)); })());
  }, 120000);

  it('has all the hair, or the hat, inside its band on every hairstyle, and once it has been thrown too', () => {
    expect(rows).toHaveLength(100);
    expect(rows.filter((r) => Math.max(r.on, r.landed) > 0.006)).toEqual([]);
  });

  it('still sits on the head', () => {
    for (const r of rows) { expect(r.up).toBeLessThan(0.05); expect(r.wide).toBeLessThan(1.31); }
  });
});
