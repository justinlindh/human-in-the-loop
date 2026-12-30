// scripts/tools/lane-limits.sh against stand-in processor topologies and a stand-in systemctl.
import { describe, it, expect, afterAll } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync,readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const script = join(import.meta.dirname, '../../scripts/tools/lane-limits.sh');
const root = makeTemp('lane-limits-');
afterAll(() => rmSync(root, { recursive: true, force: true }));

const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
// Two threads a core, numbered as Linux does: core c is CPUs c and c + cores. `l3` cores share each cache.
function machine(name, cores, l3) {
  const sys = join(root, name);
  const list = (lo, hi) => (lo === hi ? `${lo},${lo + cores}` : `${lo}-${hi},${lo + cores}-${hi + cores}`);
  for (let cpu = 0; cpu < cores * 2; cpu++) {
    const core = cpu % cores;
    const first = core - (core % l3);
    put(join(sys, `cpu${cpu}/topology/thread_siblings_list`), `${list(core, core)}\n`);
    put(join(sys, `cpu${cpu}/cache/index3/shared_cpu_list`), `${list(first, Math.min(first + l3, cores) - 1)}\n`);
  }
  return sys;
}

const bin = join(root, 'bin');
put(join(bin, 'systemctl'), '#!/bin/sh\necho "$*" >>"$CALLS"\ncase "$*" in *"$REFUSE"*) exit 1;; esac\n');
put(join(bin, 'taskset'), '#!/bin/sh\necho "$*" >>"$PINS"\n');
put(join(bin, 'systemctl'), '#!/bin/sh\ncase "$*" in *" show "*) echo /a.scope; exit;; esac\necho "$*" >>"$CALLS"\ncase "$*" in *"$REFUSE"*) exit 1;; esac\n');
chmodSync(join(bin, 'systemctl'), 0o755);
chmodSync(join(bin, 'taskset'), 0o755);
const cgroups = join(root, 'cgroup');
put(join(cgroups, 'a.scope/cgroup.procs'), '');
const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []);
const run = (args, sys, refuse = 'nothing') => {
  const calls = join(root, 'calls'), pins = join(root, 'pins');
  rmSync(calls, { force: true });
  rmSync(pins, { force: true });
  const r = spawnSync('bash', [script, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HITL_SYSFS: sys, HITL_CGROUPFS: cgroups, CALLS: calls, PINS: pins, REFUSE: refuse } });
  return { status: r.status, out: r.stdout.trim(), calls: lines(calls), pins: lines(pins) };
};

describe('lane-limits.sh cpus', () => {
  it('takes the L3 half without CPU 0', () => {
    expect(run(['cpus'], machine('two', 16, 8)).out).toBe('8-15,24-31');
  });

  it('takes half the cores where one cache covers them all', () => {
    expect(run(['cpus'], machine('one', 4, 4)).out.split(',')).toEqual(['2', '6', '3', '7']);
  });

  it('says nothing for a single core', () => {
    expect(run(['cpus'], machine('single', 1, 1)).out).toBe('');
  });
});

describe('lane-limits.sh apply', () => {
  const sys = machine('apply', 16, 8);
  const set = (p) => `--user set-property --runtime a.scope ${p}`;

  it('sets the three limits on the unit until it ends', () => {
    expect(run(['apply', 'a.scope'], sys)).toMatchObject({ status: 0, calls: [set('CPUWeight=20'), set('IOWeight=10'), set('AllowedCPUs=8-15,24-31')] });
  });

  it('still sets the others when one is refused', () => {
    const r = run(['apply', 'a.scope'], sys, 'IOWeight');
    expect(r.status).toBe(1);
    expect(r.calls).toHaveLength(3);
  });

  it('pins the unit\'s processes and their descendants, wherever those have moved', async () => {
    // A shell and its child stand for a browser: only the shell is listed in the unit's cgroup.
    const parent = spawn('sh', ['-c', 'sleep 30 & echo $!; wait']);
    try {
      const child = await new Promise((resolve) => parent.stdout.once('data', (d) => resolve(String(d).trim())));
      // A 0 is how a cgroup lists a process from another PID namespace. Followed, it would reach every
      // process on the machine, since the kernel's first ones have 0 as their parent.
      writeFileSync(join(cgroups, 'a.scope/cgroup.procs'), `0\n${parent.pid}\n`);
      const r = run(['apply', 'a.scope'], sys);
      expect(r.status).toBe(0);
      expect(r.pins).toEqual([`-a -c -p 8-15,24-31 ${parent.pid}`, `-a -c -p 8-15,24-31 ${child}`]);
    } finally {
      process.kill(Number(spawnSync('pgrep', ['-P', String(parent.pid)], { encoding: 'utf8' }).stdout.trim()) || parent.pid);
      parent.kill();
      writeFileSync(join(cgroups, 'a.scope/cgroup.procs'), '');
    }
  });

  it('refuses a missing unit', () => {
    expect(run(['apply'], sys)).toMatchObject({ status: 2, calls: [] });
  });
});
