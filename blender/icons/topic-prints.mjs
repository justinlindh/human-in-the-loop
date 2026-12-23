// The pictures topics.py can build (product categories, research, training, product sizes, eras, marks, moods) and a
// fingerprint of each: its own function with the helpers it reaches, its camera view, and the palette
// colours it uses. Used by items.mjs, to tell when a picture is out of date without starting Blender.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PALETTE } from '../../src/render/palette.js';

const source = readFileSync(new URL('./topics.py', import.meta.url), 'utf8');
const functions = source.split(/^(?=def )/m).slice(1).map((text) => [/^def (\w+)/.exec(text)[1], text.replace(/\n+(#[^\n]*\n*)*$/, '')]);
const helpers = new Map(functions.filter(([name]) => name[0] === '_'));
const builders = new Map(functions.filter(([name]) => name[0] !== '_').map(([name, text]) => [name.replace('_', '.'), text]));
const named = (name) => new RegExp(`^${name} = (.*)$`, 'm').exec(source)[1];
const views = /^VIEWS = \{[^}]*\}/m.exec(source)[0].replace(/\b(FACE|MARK|MOOD)\b/g, named);

export const TOPICS = [...builders.keys()];

function reached(text, seen = new Set()) {
  for (const [name, body] of helpers) if (!seen.has(name) && text.includes(`${name}(`)) { seen.add(name); reached(body, seen); }
  return seen;
}

export function topicPrint(id) {
  const own = builders.get(id), code = [own, ...[...reached(own)].sort().map((name) => helpers.get(name))].join('\n');
  const colors = Object.keys(PALETTE).filter((c) => code.includes(`'${c}'`)).map((c) => `${c}:${PALETTE[c]}`);
  const view = views.split(`'${id}': `)[1]?.split(')')[0] ?? '';
  return createHash('sha256').update([code, view, ...colors].join('\n')).digest('hex').slice(0, 16);
}
