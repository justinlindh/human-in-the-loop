// Runs the loop check's cases side by side and counts the ones that failed.
//
// A case is `async (log, worker) => failed`: it logs its lines and returns a truthy value when it
// failed. It also counts as failed when it throws or logs a `LOOP FAIL` line, so a printed failure
// can never leave the run passing. Lines print in the cases' own order, each case's once every case
// before it has printed. `jobs` workers each get one `start(w)` and take cases in `order`.
export async function runCases(cases, { jobs, start, order = cases.map((_, i) => i), print = console.log }) {
  const outs = cases.map(() => null);
  let next = 0, printed = 0, failed = 0;
  const flush = () => { while (printed < outs.length && outs[printed]) { for (const l of outs[printed]) print(l); printed++; } };
  await Promise.all(Array.from({ length: Math.min(jobs, cases.length) }, async (_, w) => {
    const worker = await start(w);
    while (next < cases.length) {
      const i = order[next++], lines = [];
      let bad;
      try { bad = await cases[i]((l) => lines.push(l), worker); } catch (e) { bad = true; lines.push(`LOOP FAIL check ${i + 1}: ${e.message}`); }
      // Added after the case ends: the other workers count while this one waits.
      if (bad || lines.some((l) => l.startsWith('LOOP FAIL'))) failed++;
      outs[i] = lines;
      flush();
    }
  }));
  return failed;
}
