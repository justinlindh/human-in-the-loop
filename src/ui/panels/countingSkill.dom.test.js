// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { countsMostIn, countingSkill } from './common.js';

const person = { id: 'a', role: 'engineer', skills: { features: 80, polish: 61.4, reliability: 40, novelty: 20 } };

describe('the skill a job goes by', () => {
  it('is named for the job somebody does', () => {
    const s = { staff: [], agents: [] };
    expect(countsMostIn(s, 'support', 'polish')).toBe('counts most in Support');
    expect(countsMostIn(s, 'sales', 'features')).toBe('counts most in Sales');
    expect(countsMostIn(s, 'marketing', 'novelty')).toBe('counts most in Marketing');
    expect(countsMostIn(s, 'support', 'features')).toBe(null);
  });

  it('is shown with their number for a job they could take', () => {
    expect(countingSkill(person, 'support')).toBe('Craft 61 counts most');
    expect(countingSkill(person, 'security')).toBe('Rigor 40 counts most');
    expect(countingSkill(person, 'oversight')).toBe('Rigor 40 counts most');
  });

  it('is none on a project, maintenance or nothing', () => {
    for (const type of ['project', 'maintenance', 'idle']) {
      expect(countingSkill(person, type)).toBe(null);
      expect(countsMostIn({ staff: [] }, type, 'features')).toBe(null);
    }
  });
});
