import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { headerComment } from '../../blender/checks/usage.mjs';
import { personSides } from '../../blender/checks/sweep-plan.js';

describe('check --help', () => {
  it('reads the leading comment block only', () => {
    expect(headerComment('#!/usr/bin/env node\n// Title\n//\n//   --flag\nimport x from "y";\n// later\n')).toBe('Title\n\n  --flag');
  });
  for (const [tool, first] of [['sweep', 'Scene integrity sweep'], ['pose', 'Pose checks from geometry']]) {
    it.each(['--help', '-h'])(`${tool} %s prints its usage and starts nothing`, (flag) => {
      const script = fileURLToPath(new URL(`../../blender/checks/${tool}.mjs`, import.meta.url));
      const r = spawnSync(process.execPath, [script, flag], { encoding: 'utf8', timeout: 60000 });
      expect(r.status).toBe(0);
      expect(r.stderr).toBe('');
      expect(r.stdout.startsWith(first)).toBe(true);
      expect(r.stdout).not.toContain('import ');
    });
  }
});

describe('person rows', () => {
  it('name what each side is doing', () => {
    expect(personSides({ walking: true, moment: 'printer' }, { moment: 'printer', anim: 'peer' })).toEqual(['person(walking, moment printer)', 'person(moment printer)']);
    expect(personSides({ walking: true, standup: true, anim: 'sit' }, { standup: true, anim: 'idle' })).toEqual(['person(walking, standup)', 'person(standup)']);
    expect(personSides({ walking: true }, { anim: 'typing' })).toEqual(['person(walking)', 'person(typing)']);
    expect(personSides({}, { anim: 'sit' })).toEqual(['person(still)', 'person(sit)']);
  });
});
