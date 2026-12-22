// One more try for an engine child process that crashed before it replied: Node's own worker threads
// can abort inside glibc with none of the child's code at fault. A child that replied, exited with a
// code or was stopped by a signal is not run again.

// The signals of a process that crashed, as opposed to one that was stopped.
const CRASHED = new Set(['SIGABRT', 'SIGSEGV', 'SIGBUS', 'SIGILL']);

// `attempt()` runs the child and resolves with { replied, signal, result, error }, `error` being what
// to print about a child that did not reply. Resolves with the result of the last run.
export async function retryCrash(attempt, name, warn = (line) => console.error(line)) {
  let run = await attempt();
  if (!run.replied && CRASHED.has(run.signal)) {
    warn(`${name} crashed, running it once more: ${run.error}`);
    run = await attempt();
  }
  return run.result;
}
