// One slice of pose.mjs --matrix, played in a process of its own that replies with its cells over IPC.
// A process that crashes before replying runs once more, and says so (crash-retry.mjs).
import { retryCrash } from '../../scripts/studio/crash-retry.mjs';

// `start()` forks the slice with a piped stderr and an IPC channel; `children` holds what is running,
// for the caller's signal handlers. Resolves with the slice's cells.
export async function sliceCells(start, name, { children = new Set(), warn } = {}) {
  const got = await retryCrash(() => new Promise((done) => {
    const p = start();
    children.add(p);
    let reply = null, err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('message', (m) => { reply = m; });
    p.on('close', (code, signal) => {
      children.delete(p);
      const error = `exited ${code ?? signal}: ${err.trim().split('\n').slice(-3).join(' | ')}`;
      done({ replied: !!reply, signal, error, stderr: err, result: reply ?? { error } });
    });
  }), `pose: matrix slice ${name}`, warn);
  if (got.error) throw new Error(`pose: matrix slice ${name} ${got.error}`);
  return got.cells;
}
