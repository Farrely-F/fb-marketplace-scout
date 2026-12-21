import { describe, expect, it } from 'vitest';
import { jaroWinkler, levenshtein } from '../src/core/match/distance';
import { compileQuery, expandQuery, scoreTitle } from '../src/core/match/score';
import { tokenize } from '../src/core/match/normalize';

const score = (q: string, title: string, mode: 'exact' | 'fuzzy' | 'semantic' | 'combined' = 'combined') => scoreTitle(compileQuery(q, mode), title);

describe('distances', () => {
  it('levenshtein', () => { expect(levenshtein('poco', 'poko')).toBe(1); expect(levenshtein('', 'abc')).toBe(3); expect(levenshtein('kitten', 'sitting')).toBe(3); });
  it('jaro-winkler', () => { expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 2); expect(jaroWinkler('abc', 'xyz')).toBe(0); });
});

describe('tokenize', () => {
  it('splits glued model names and collapses repeats', () => {
    expect(tokenize('POCOX6 Pro')).toEqual(['poco', 'x6', 'pro']);
    expect(tokenize('Poooco!!')).toEqual(['poco']);
  });
});

describe('Poco scenario (combined, threshold .65)', () => {
  const q = 'HP Poco';
  for (const t of ['Hape Poco', 'HP Poko', 'Xiaomi Poco', 'Poco X6', 'Poco F6', 'Handphone Poco', 'POCO Phone', 'Poco X6 Pro 8/256 mulus']) {
    it(`matches "${t}"`, () => expect(score(q, t)).toBeGreaterThanOrEqual(0.65));
  }
  for (const t of ['Xiaomi Redmi Note 12', 'Samsung Galaxy A54', 'HP Laptop Pavilion', 'Polo shirt', 'Xiaomi Mi Band']) {
    it(`rejects "${t}"`, () => expect(score(q, t)).toBeLessThan(0.65));
  }
  it('Poco alone does not match every Xiaomi', () => {
    expect(score('poco', 'Xiaomi Redmi 12')).toBeLessThan(0.65);
    expect(score('poco', 'Xiaomi 13T')).toBeLessThan(0.65);
  });
  it('model number is respected', () => {
    expect(score('poco x6', 'Poco X6 Pro')).toBeGreaterThanOrEqual(0.65);
    expect(score('poco x6', 'Poco F6')).toBeLessThan(0.65);
  });
});

describe('modes', () => {
  it('exact only literal', () => { expect(score('poco', 'Poko X6', 'exact')).toBe(0); expect(score('poco', 'Poco X6', 'exact')).toBe(1); });
  it('semantic uses lexicon not typos', () => { expect(score('hp', 'Hape bekas', 'semantic')).toBeGreaterThan(0.9); expect(score('samsung', 'Samsunk A5', 'semantic')).toBe(0); });
  it('fuzzy catches typos not synonyms', () => { expect(score('samsung', 'Samsunk A5', 'fuzzy')).toBeGreaterThan(0.65); expect(score('hp', 'Hape', 'fuzzy')).toBe(0); });
  it('empty query matches all', () => expect(score('', 'anything')).toBe(1));
});

describe('expandQuery', () => {
  it('offers alternative spellings, original excluded', () => {
    const e = expandQuery('hp poco');
    expect(e).toContain('hape poco');
    expect(e).toContain('hp poko');
    expect(e).not.toContain('hp poco');
  });
});
