// Names a module uses but never imports or declares, and that no browser, worker or language global
// provides. Such a name only fails when its line runs, so neither the build nor an import does.
// Usage: node scripts/tools/undefined-names.mjs [--root <dir>] [file...]
// With no files, every .js and .mjs under <root>/src that is not a test.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { parseAst } from 'vite';

// Listed by hand: window also has names like `name`, `status`, `event` and `top`, which in a module
// are nearly always a missing declaration.
const PLATFORM = `
  AbortController AbortSignal Audio AudioBuffer AudioContext AudioNode AudioParam AudioWorkletNode
  AudioWorkletProcessor BaseAudioContext Blob BroadcastChannel CSS CSSStyleSheet ClipboardItem CustomEvent
  DOMException DOMMatrix DOMParser DOMPoint DOMRect Document DocumentFragment Element Event EventTarget
  File FileReader FontFace FormData GainNode HTMLAnchorElement HTMLButtonElement HTMLCanvasElement
  HTMLElement HTMLImageElement HTMLInputElement HTMLMediaElement HTMLSelectElement HTMLTextAreaElement
  HTMLVideoElement Headers Image ImageBitmap ImageData IntersectionObserver KeyboardEvent
  MediaRecorder MediaStream MessageChannel MouseEvent MutationObserver Node NodeFilter NodeList
  Notification OfflineAudioContext OffscreenCanvas Option Path2D Performance PerformanceObserver
  PointerEvent Request ResizeObserver Response SVGElement Text TextDecoder TextEncoder TouchEvent URL
  URLSearchParams VideoFrame WebGL2RenderingContext WebGLRenderingContext WebSocket WheelEvent Worker
  XMLSerializer XMLHttpRequest addEventListener alert atob btoa caches cancelAnimationFrame
  cancelIdleCallback clearInterval clearTimeout confirm console createImageBitmap crypto
  currentFrame currentTime customElements devicePixelRatio dispatchEvent document fetch
  getComputedStyle getSelection history importScripts indexedDB innerHeight innerWidth localStorage
  location matchMedia navigator performance postMessage prompt queueMicrotask registerProcessor
  removeEventListener reportError requestAnimationFrame requestIdleCallback sampleRate screen
  scrollX scrollY self sessionStorage setInterval setTimeout structuredClone visualViewport window
`.trim().split(/\s+/);
const KNOWN = new Set([...runInNewContext('Object.getOwnPropertyNames(globalThis)'), ...PLATFORM,
  '__HITL_VERSION__']); // vite.config.js `define`
// Node's globals belong to tests, to everything outside src/, and to the command-line scripts inside
// it, which import from `node:` or start with `#!`. The game's own modules run in a browser.
const NODE_SCRIPT = /^#!|\bfrom\s+['"]node:/;
const NODE_GLOBALS = new Set(['Buffer', 'process', 'setImmediate', 'clearImmediate', '__dirname', '__filename']);
const isTest = (path) => /\.test\.m?js$/.test(path);
const runsInNode = (path, source) => !path.startsWith('src/') || isTest(path) || NODE_SCRIPT.test(source);

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const isNode = (v) => v !== null && typeof v === 'object' && typeof v.type === 'string';
const children = (node) => Object.values(node).flat().filter(isNode);

function patternNames(p, out) {
  if (!p) return;
  if (p.type === 'Identifier') out.add(p.name);
  else if (p.type === 'ObjectPattern') for (const q of p.properties) patternNames(q.type === 'RestElement' ? q.argument : q.value, out);
  else if (p.type === 'ArrayPattern') for (const e of p.elements) patternNames(e, out);
  else if (p.type === 'RestElement') patternNames(p.argument, out);
  else if (p.type === 'AssignmentPattern') patternNames(p.left, out);
}

// `var` belongs to the whole function, however deep in blocks it is written.
function varNames(node, out) {
  if (FUNCTIONS.has(node.type) || node.type === 'StaticBlock') return;
  if (node.type === 'VariableDeclaration' && node.kind === 'var') for (const d of node.declarations) patternNames(d.id, out);
  for (const c of children(node)) varNames(c, out);
}

// Names declared directly in a list of statements.
function lexicalNames(statements, out) {
  for (let s of statements) {
    if ((s.type === 'ExportNamedDeclaration' || s.type === 'ExportDefaultDeclaration') && s.declaration) s = s.declaration;
    if (s.type === 'VariableDeclaration') for (const d of s.declarations) patternNames(d.id, out);
    else if ((s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') && s.id) out.add(s.id.name);
    else if (s.type === 'ImportDeclaration') for (const i of s.specifiers) out.add(i.local.name);
  }
}

/** Every use of an unknown name in `source`, as { name, line, column } in source order. */
export function undefinedNames(source, { path = 'src/' } = {}) {
  const found = [];
  const scopes = [];
  const node = runsInNode(path, source);
  const test = isTest(path); // vitest gives tests a `require`, which no other ES module has
  const declared = (name) => KNOWN.has(name) || (node && NODE_GLOBALS.has(name)) || (test && name === 'require')
    || scopes.some((s) => s.has(name));
  const scoped = (names, run) => { scopes.push(names); run(); scopes.pop(); };

  const use = (id) => {
    if (declared(id.name)) return;
    const before = source.slice(0, id.start).split('\n');
    found.push({ name: id.name, line: before.length, column: before.at(-1).length + 1 });
  };

  // A binding or assignment target. Its defaults and computed keys are read; its names are read only
  // when assigning (`x = 1` needs an `x`), not when declaring.
  const pattern = (p, assigning) => {
    if (!p) return;
    if (p.type === 'Identifier') { if (assigning) use(p); return; }
    if (p.type === 'ObjectPattern') {
      for (const q of p.properties) {
        if (q.type === 'RestElement') pattern(q.argument, assigning);
        else { if (q.computed) visit(q.key); pattern(q.value, assigning); }
      }
    } else if (p.type === 'ArrayPattern') for (const e of p.elements) pattern(e, assigning);
    else if (p.type === 'RestElement') pattern(p.argument, assigning);
    else if (p.type === 'AssignmentPattern') { pattern(p.left, assigning); visit(p.right); }
    else visit(p);
  };

  function visit(node) {
    if (!node) return;
    switch (node.type) {
      case 'Identifier': use(node); return;
      case 'Program': {
        const names = new Set();
        varNames(node, names);
        lexicalNames(node.body, names);
        scoped(names, () => node.body.forEach(visit));
        return;
      }
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': {
        const params = new Set(node.type === 'ArrowFunctionExpression' ? [] : ['arguments']);
        if (node.id) params.add(node.id.name);
        for (const p of node.params) patternNames(p, params);
        // Parameter defaults cannot see what the body declares, so the body is a scope of its own.
        scoped(params, () => {
          for (const p of node.params) pattern(p, false);
          if (node.body.type !== 'BlockStatement') { visit(node.body); return; }
          const body = new Set();
          varNames(node.body, body);
          lexicalNames(node.body.body, body);
          scoped(body, () => node.body.body.forEach(visit));
        });
        return;
      }
      case 'BlockStatement': case 'StaticBlock': {
        const names = new Set();
        if (node.type === 'StaticBlock') for (const s of node.body) varNames(s, names);
        lexicalNames(node.body, names);
        scoped(names, () => node.body.forEach(visit));
        return;
      }
      case 'SwitchStatement': {
        visit(node.discriminant);
        const names = new Set();
        lexicalNames(node.cases.flatMap((c) => c.consequent), names);
        scoped(names, () => node.cases.forEach(visit));
        return;
      }
      case 'ForStatement': case 'ForInStatement': case 'ForOfStatement': {
        const names = new Set();
        const head = node.init ?? node.left;
        if (head?.type === 'VariableDeclaration') for (const d of head.declarations) patternNames(d.id, names);
        scoped(names, () => {
          if (node.type === 'ForStatement') [node.init, node.test, node.update, node.body].forEach(visit);
          else {
            if (node.left.type === 'VariableDeclaration') visit(node.left); else pattern(node.left, true);
            visit(node.right);
            visit(node.body);
          }
        });
        return;
      }
      case 'CatchClause': {
        const names = new Set();
        patternNames(node.param, names);
        scoped(names, () => { pattern(node.param, false); visit(node.body); });
        return;
      }
      case 'ClassDeclaration': case 'ClassExpression':
        scoped(new Set(node.id ? [node.id.name] : []), () => { visit(node.superClass); visit(node.body); });
        return;
      case 'VariableDeclaration':
        for (const d of node.declarations) { pattern(d.id, false); visit(d.init); }
        return;
      case 'AssignmentExpression': pattern(node.left, true); visit(node.right); return;
      case 'UnaryExpression': {
        let arg = node.argument;
        while (arg.type === 'ParenthesizedExpression') arg = arg.expression;
        if (node.operator === 'typeof' && arg.type === 'Identifier') return; // safe on an unknown name
        visit(node.argument);
        return;
      }
      case 'MemberExpression': visit(node.object); if (node.computed) visit(node.property); return;
      case 'Property': case 'MethodDefinition': case 'PropertyDefinition': case 'AccessorProperty':
        if (node.computed) visit(node.key);
        visit(node.value);
        return;
      case 'LabeledStatement': visit(node.body); return;
      case 'ExportNamedDeclaration':
        if (node.declaration) visit(node.declaration);
        else if (!node.source) for (const s of node.specifiers) visit(s.local);
        return;
      case 'ImportDeclaration': case 'ExportAllDeclaration': case 'MetaProperty':
      case 'BreakStatement': case 'ContinueStatement':
        return;
      default: children(node).forEach(visit);
    }
  }

  visit(parseAst(source));
  return found.sort((a, b) => a.line - b.line || a.column - b.column);
}

function sourceFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.m?js$/.test(e.name) && !/\.test\.m?js$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
    .sort();
}

function main(argv) {
  const usage = 'usage: node scripts/tools/undefined-names.mjs [--root <dir>] [file...]';
  let root = process.cwd();
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help' || argv[i] === '-h') { console.log(usage); return 0; }
    if (argv[i] === '--root' && argv[i + 1]) root = resolve(argv[++i]);
    else if (argv[i].startsWith('-')) { console.error(usage); return 2; }
    else files.push(resolve(argv[i]));
  }
  let list, failures = 0;
  try {
    list = files.length ? files : sourceFiles(join(root, 'src'));
  } catch (e) {
    console.error(`undefined-names: ${e.message}`);
    return 2;
  }
  if (!list.length) { console.error(`undefined-names: no source files under ${join(root, 'src')}`); return 2; }
  const missing = files.find((f) => !existsSync(f));
  if (missing) { console.error(`undefined-names: no such file: ${missing}`); return 2; }
  for (const file of list) {
    const shown = relative(root, file);
    try {
      for (const f of undefinedNames(readFileSync(file, 'utf8'), { path: shown.split(sep).join('/') })) {
        console.log(`FAIL: ${shown}:${f.line}:${f.column}: ${f.name} is used but never imported or declared`);
        failures++;
      }
    } catch (e) {
      console.log(`FAIL: ${shown}: ${e.message.split('\n')[0]}`);
      failures++;
    }
  }
  console.log(`undefined-names: ${list.length} files, ${failures} problem${failures === 1 ? '' : 's'}`);
  return failures ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main(process.argv.slice(2));
