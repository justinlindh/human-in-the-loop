// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { watchPresses, pressCue } from './pressSound.js';

watchPresses();

function cueOnPress(cls) {
  const b = document.body.appendChild(document.createElement('button'));
  b.className = cls;
  const inner = b.appendChild(document.createElement('span'));
  let cue;
  b.addEventListener('click', () => { cue = pressCue('confirm'); });
  inner.click();
  b.remove();
  return cue;
}

describe('press sounds', () => {
  it('gives yellow buttons the deeper press and the rest the light one', () => {
    expect(cueOnPress('btn go')).toBe('pressMain');
    expect(cueOnPress('btn main')).toBe('pressMain');
    expect(cueOnPress('hud-btn hud-turn')).toBe('pressMain');
    expect(cueOnPress('btn go small')).toBe('press');
    expect(cueOnPress('btn')).toBe('press');
  });

  it('keeps other cues, and takes a cue with no button as a light press', () => {
    expect(pressCue('error')).toBe('error');
    expect(pressCue('click')).toBe('press');
  });
});
