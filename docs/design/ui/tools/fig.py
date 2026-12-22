#!/usr/bin/env python3
"""Drive a FigCraft window that open.sh opened. Needs only Python 3.
  fig.py <port> <command> ['<json params>']   run an app command, e.g. fig.py 7961 component.list
  fig.py <port> batch <file.json>             run [{"command": .., "params": {..}}, ...] as one undo step
  fig.py <port> :<method> ['<json params>']   call a control method, e.g. :node.get, :document.inspect, :ui.render
  fig.py <port> shot <out.png>                picture of the window
In params, a "path" that is not absolute is taken from the design folder. Prints JSON; exits 1 with the app's error."""
import base64, json, os, socket, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(os.environ.get('XDG_CACHE_HOME') or os.path.expanduser('~/.cache'), 'hitl-ui-design')


def token(port):
    try:
        with open(os.path.join(CACHE, port, 'control', port + '.token')) as f:
            return f.read().strip()
    except OSError:
        sys.exit(f'fig.py: no window on port {port}. Start one with tools/open.sh {port}')


def call(port, method, params, wait=300):
    msg = {'id': 1, 'method': method, 'params': params, 'timeoutMs': wait * 1000, 'token': token(port)}
    buf = b''
    try:
        with socket.create_connection(('127.0.0.1', int(port)), timeout=wait) as s:
            s.sendall((json.dumps(msg) + '\n').encode())
            while not buf.endswith(b'\n'):
                part = s.recv(1 << 20)
                if not part:
                    break
                buf += part
    except OSError as e:
        sys.exit(f'fig.py: port {port} does not answer ({e})')
    return json.loads(buf)


def params(rest):
    try:
        p = json.loads(rest[0]) if rest else {}
    except ValueError as e:
        sys.exit(f'fig.py: the params are not valid JSON: {e}')
    if isinstance(p.get('path'), str):
        p['path'] = os.path.join(ROOT, p['path'])
    return p


def main(a):
    if len(a) < 2 or not a[0].isdigit() or (a[1] in ('batch', 'shot') and len(a) < 3):
        sys.exit(__doc__)
    port, what, rest = a[0], a[1], a[2:]
    if what == 'batch':
        try:
            with open(rest[0]) as f:
                commands = json.load(f)
        except OSError as e:
            sys.exit(f'fig.py: cannot read {rest[0]}: {e.strerror}')
        except ValueError as e:
            sys.exit(f'fig.py: {rest[0]} is not valid JSON: {e}')
        r = call(port, 'engine.execute', {'command': 'command.batch', 'params': {'label': 'fig.py batch', 'commands': commands}})
    elif what == 'shot':
        r = call(port, 'ui.screenshot', {})
        res = r.get('result')
        png = (res.get('png') or res.get('data') or res.get('base64')) if isinstance(res, dict) else None
        if r.get('ok') and png:
            with open(rest[0], 'wb') as f:
                f.write(base64.b64decode(png.split(',')[-1]))
            print(json.dumps({'path': rest[0]}))
            return
    elif what.startswith(':'):
        r = call(port, what[1:], params(rest))
    else:
        r = call(port, 'engine.execute', {'command': what, 'params': params(rest)})
    if not r.get('ok'):
        sys.exit('error: ' + str(r.get('error')))
    print(json.dumps(r.get('result'), ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1:])
