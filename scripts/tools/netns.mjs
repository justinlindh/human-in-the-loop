// Runs a tool again inside a network namespace that has only loopback, so that an address change on
// the machine's own interfaces cannot make Chrome drop its requests to the tool's dev server
// (net::ERR_NETWORK_CHANGED). Where namespaces can't be made, the tool carries on where it is.
//
// The second unshare maps the caller's own user back, so files and the GPU are used as usual. It also
// changes credentials, which clears a parent-death signal, so setpriv sets that after it.
import { spawnSync } from 'node:child_process';
import { readdirSync, readlinkSync } from 'node:fs';
import { constants } from 'node:os';

const INSIDE = 'HITL_NETNS';

export function netnsCommand(command, { uid = process.getuid(), gid = process.getgid() } = {}) {
  return ['unshare', ['--map-root-user', '--net', 'sh', '-c', 'ip link set lo up && exec "$@"', 'sh',
    'unshare', `--map-user=${uid}`, `--map-group=${gid}`, 'setpriv', '--pdeathsig', 'TERM', ...command]];
}

// Whether this run needs the machine's network: a server given by address, or new pictures to publish.
export const needsNetwork = (argv) => argv.some((a) => a === '--url' || a.startsWith('--url=') || a === '--update');

// The lock files the render lock's holder has open, one a line. A process in a user namespace may not
// read an outside process's open files, so scripts/render-lock-held.sh gets them from here.
export function heldLocks(holder) {
  if (!/^\d+$/.test(holder ?? '')) return '';
  const open = (fd) => { try { return readlinkSync(`/proc/${holder}/fd/${fd}`); } catch { return ''; } };
  try { return readdirSync(`/proc/${holder}/fd`).map(open).filter((f) => f.endsWith('.lock')).join('\n'); } catch { return ''; }
}

export function isolateNetwork({ env = process.env, argv = process.argv, say = console.error } = {}) {
  // HITL_NETNS=1 marks a process already inside; 0 turns this off.
  if (env.CI || env[INSIDE]) return;
  const stay = (why) => say(`net: the machine's network (${why})`);
  if (needsNetwork(argv)) return stay('this run asks for it');
  const [cmd, args] = netnsCommand(['true']);
  if (spawnSync(cmd, args, { stdio: 'ignore' }).status !== 0) return stay('network namespaces are not available here');
  say('net: loopback only');
  const [run, runArgs] = netnsCommand([process.execPath, ...process.execArgv, ...argv.slice(1)]);
  const r = spawnSync(run, runArgs, { stdio: 'inherit', env: { ...env, [INSIDE]: '1', HITL_NETNS_LOCKS: heldLocks(env.HITL_RENDER_LOCK_HELD) } });
  process.exit(r.status ?? 128 + (constants.signals[r.signal] ?? 0));
}
