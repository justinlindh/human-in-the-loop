import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { undefinedNames } from '../../scripts/tools/undefined-names.mjs';

const TOOL = resolve('scripts/tools/undefined-names.mjs');
const names = (source) => undefinedNames(source).map((f) => f.name);

describe('undefinedNames', () => {
  it('reports a name dropped from an import, with its place', () => {
    expect(undefinedNames("import { A } from './a.js';\nexport const f = () => A + MODEL;\n"))
      .toEqual([{ name: 'MODEL', line: 2, column: 28 }]);
  });

  it('follows module, function, block, class and catch scope', () => {
    expect(names(`
      import d, * as all from 'x';
      export default function main(a, { b, c: e = a, ...f }, [g, , h = b] = [], ...i) {
        late(); var v1 = [d, all, e, f, g, h, i, arguments, main];
        { var hoisted = 1; let block = 2; block++; }
        hoisted++;
        for (let k = 0; k < 1; k++) k;
        for (const [m, n] of []) m + n;
        for (const o in {}) o;
        switch (a) { case 1: { const s = 1; s; break; } default: const t = 1; t; }
        try { v1; } catch ({ message }) { message; } finally {}
        try {} catch {}
        loop: for (;;) break loop;
        class C extends Object { #p = 1; static q = C; [a] = 2; get r() { return this.#p; } static { var w = 1; w; } }
        const x = class Y { z() { return Y; } };
        const y = function named() { return named; };
        return { a, key: C, [b]: x, y, m() {} }.other?.thing;
        function late() {}
      }
      export { main as renamed };
      export * as ns from 'y';
      export { gone as back } from 'z';
      import.meta.url; new.target;
    `.replace('new.target;', ''))).toEqual([]);
  });

  it('keeps a block, parameter default or catch name inside it', () => {
    expect(names('{ let a = 1; } a;')).toEqual(['a']);
    expect(names('function f(x = y) { let y = 1; }')).toEqual(['y']);
    expect(names('try {} catch (err) {} err;')).toEqual(['err']);
    expect(names('for (let i = 0; i < 1; i++) {} i;')).toEqual(['i']);
    expect(names('const x = class Y {}; Y;')).toEqual(['Y']);
    expect(names('() => arguments;')).toEqual(['arguments']);
  });

  it('reads assignment targets, computed keys, shorthand and exports', () => {
    expect(names('a = 1;')).toEqual(['a']);
    expect(names('[b, { c: d }] = [];')).toEqual(['b', 'd']);
    expect(names('e += 1; f++;')).toEqual(['e', 'f']);
    expect(names('for (g of []) {}')).toEqual(['g']);
    expect(names('({ h }); ({ [i]: 1 }); const { [j]: k = l } = {}; k;')).toEqual(['h', 'i', 'j', 'l']);
    expect(names('export { m };')).toEqual(['m']);
    expect(names('`${n}`; o?.p; q[r];')).toEqual(['n', 'o', 'q', 'r']);
  });

  it('allows typeof on an unknown name, but not a member of one', () => {
    expect(names('typeof maybe; typeof (other);')).toEqual([]);
    expect(names('typeof maybe.field;')).toEqual(['maybe']);
  });

  it('allows Node globals in tests and outside src/', () => {
    expect(undefinedNames('__dirname; process;', { path: 'src/a.test.js' })).toEqual([]);
    expect(undefinedNames('process;', { path: 'scripts/a.js' })).toEqual([]);
    expect(undefinedNames('process;', { path: 'src/ui/a.js' })).toHaveLength(1);
  });

  it('knows language and browser globals, and Node globals only in a Node script', () => {
    expect(names('Math.max(NaN, Infinity); window.x; document; requestAnimationFrame; ClipboardItem;')).toEqual([]);
    expect(names('name; status; event;')).toEqual(['name', 'status', 'event']);
    expect(names('process.exit(); Buffer;')).toEqual(['process', 'Buffer']);
    expect(names("import { x } from 'node:fs';\nprocess.exit(x, Buffer);")).toEqual([]);
  });
});

describe('the command', () => {
  const tree = (files) => {
    const root = makeTemp('undefined-names-');
    mkdirSync(join(root, 'src', 'deep'), { recursive: true });
    for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
    return root;
  };
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });

  it('exits 1 and names each find, skipping tests', () => {
    const root = tree({ 'src/deep/a.js': 'MODEL;\n', 'src/a.test.js': 'it();\n' });
    const r = run('--root', root);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('FAIL: src/deep/a.js:1:1: MODEL is used but never imported or declared');
    expect(r.stdout).toContain('1 files, 1 problem');
  });

  it('exits 1 for a file that does not parse', () => {
    const r = run('--root', tree({ 'src/a.js': 'const = ;\n' }));
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('FAIL: src/a.js:');
  });

  it('exits 2 on bad input rather than passing', () => {
    expect(run('--bogus').status).toBe(2);
    expect(run('--root', tree({})).status).toBe(2);
    expect(run('--root', join(tree({}), 'nowhere')).status).toBe(2);
    expect(run(join(tree({}), 'gone.js')).status).toBe(2);
  });

  it('passes on this repository', () => {
    expect(execFileSync(process.execPath, [TOOL], { encoding: 'utf8' })).toContain('0 problems');
  });
});
