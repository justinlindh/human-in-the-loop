// clip.mjs with neither --plain nor --rig: the plain run and then the rig run, each a process of its
// own (so each keeps its own cached pass), every line marked with its variant and one closing line
// naming the variant of each failure.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { constants as osConstants } from 'node:os';

export const VARIANTS = ['plain', 'rig'];

// Exits once stdout has taken everything written to it: a bare process.exit cuts off the end of a long
// report when stdout is a pipe.
export const exitFlushed = (code) => new Promise(() => process.stdout.write('', () => process.exit(code)));

// A line of one variant's output with the variant in it: `CLIP FAIL [rig] moment:letter {…}`.
export const tagLine = (variant, line) => line.replace(/^(CLIP (?:ok {2}|FAIL) )/, `$1[${variant}] `)
  .replace(/^page errors:/, `page errors [${variant}]:`).replace(/^ {2}(worst|trace) /, `  [${variant}] $1 `);

// The closing line, from each variant's { variant, code, count, failed, skipped }.
export function summary(runs) {
  const said = runs.map((r) => `${r.variant} ${r.skipped ? 'unchanged, skipped' : r.count ?? `exited ${r.code}`}`);
  const failed = runs.flatMap((r) => (r.failed.length ? r.failed : r.code ? [`the run itself (exit ${r.code})`] : []).map((name) => `${name} [${r.variant}]`));
  return `clip: ${said.join('; ')}${failed.length ? `; FAILED: ${failed.join(', ')}` : ''}`;
}

export async function runBoth(script, argv, { write = (line) => console.log(line) } = {}) {
  let child = null, stopped = null;
  const handlers = ['SIGINT', 'SIGTERM', 'SIGHUP'].map((sig) => [sig, () => { stopped = sig; child?.kill(sig); }]);
  for (const [sig, h] of handlers) process.on(sig, h);
  const runs = [];
  try {
    for (const variant of VARIANTS) {
      if (stopped) break;
      const run = { variant, code: 0, count: null, failed: [], skipped: false };
      child = spawn(process.execPath, [script, `--${variant}`, ...argv], { stdio: ['ignore', 'pipe', 'inherit'] });
      const lines = createInterface({ input: child.stdout });
      lines.on('line', (line) => {
        const fail = /^CLIP FAIL (\S+)/.exec(line);
        if (fail) run.failed.push(fail[1]);
        if (line.startsWith('page errors:')) run.failed.push('page errors');
        const count = /^clip: (\d+ of \d+ passed)/.exec(line);
        if (line.startsWith('clip: no case matches')) run.unmatched = true;
        if (/: inputs unchanged since .*, skipped$/.test(line)) run.skipped = true;
        // The run's own closing line is replaced by the one naming both.
        if (count) { run.count = count[1]; return; }
        write(tagLine(variant, line));
      });
      const read = new Promise((done) => lines.on('close', done));
      run.code = await new Promise((done) => child.on('close', (code, signal) => done(code ?? 128 + osConstants.signals[signal])));
      await read;
      // A pass says how many passed, so a pass without that line lost part of its report.
      if (!run.code && run.count === null && !run.skipped) run.failed.push('the report (no closing line)');
      runs.push(run);
      // A refused argument, or an --only that names no case, is the same answer twice.
      if (run.code === 2 || run.unmatched) return run.code;
    }
  } finally {
    for (const [sig, h] of handlers) process.off(sig, h);
  }
  if (stopped) return 128 + osConstants.signals[stopped];
  write(summary(runs));
  return runs.some((r) => r.code || r.failed.length) ? 1 : 0;
}
