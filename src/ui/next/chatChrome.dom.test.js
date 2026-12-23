// @vitest-environment happy-dom
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { createChatChrome } from './chatChrome.js';
import { needRows } from './model.js';
import { chatAppName } from '../../data/early-eras.js';
import { createGame } from '../../sim/index.js';

const ERAS = { preinternet: 'DeskNet', dotcom: 'AwayIM', web2: 'HipCheck', classic: 'Yak', agents: 'Yak' };
const state = (id) => ({ ...createGame({ seed: 1 }), era: { id }, chatPrompts: [{ id: 'p', resolved: false }] });

describe('the corner chat per era', () => {
  it('carries its era app\'s name and emblem, and changes when the era does', () => {
    const yak = document.createElement('div');
    const chrome = createChatChrome({ yak, mascot: () => Object.assign(document.createElement('img'), { className: 'nx-mascot' }), onReply: () => {} });
    yak.append(chrome.head);
    for (const [id, name] of Object.entries(ERAS)) {
      chrome.update(state(id));
      expect(chrome.head.querySelector('b').textContent).toBe(name);
      expect(yak.querySelectorAll('.nx-mascot')).toHaveLength(1);
      expect(!!yak.querySelector('img.nx-mascot')).toBe(name === 'Yak');
      expect(yak.dataset.chatApp).toBe(name.toLowerCase());
    }
  });

  it('keeps the phone\'s button named for the app, with its picture', () => {
    const yak = document.createElement('div'), key = document.createElement('button'), keyPic = document.createElement('span');
    const chrome = createChatChrome({ yak, key, keyPic, mascot: () => Object.assign(document.createElement('img'), { className: 'nx-mascot' }), onReply: () => {} });
    for (const [id, name] of Object.entries(ERAS)) {
      chrome.update(state(id));
      expect(key.getAttribute('aria-label')).toBe(`Open ${name}`);
      expect(keyPic.children).toHaveLength(1);
    }
  });

  it('names the same app in the waiting row', () => {
    for (const id of Object.keys(ERAS)) {
      const row = needRows(state(id)).find((r) => r.key === 'prompt:p');
      expect(row.title).toBe(`There's a question for you in ${chatAppName(state(id))}`);
    }
  });

  it('has no app name typed into the new interface', () => {
    const dir = 'src/ui/next';
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.js') && !f.includes('.test.'))) {
      expect(readFileSync(`${dir}/${file}`, 'utf8'), file).not.toMatch(/['"`](Yak|DeskNet|AwayIM|HipCheck)\b/);
    }
  });
});
