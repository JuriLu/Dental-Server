import { describe, expect, it } from 'vitest';

import { toService, toServiceChanges } from './service';

const prices = { ALL: 5000, EUR: 50 };

describe('toService', () => {
  it('defaults to active, without a category, and with no translations', () => {
    expect(toService({ name: 'Cleaning', prices })).toEqual({
      name: 'Cleaning',
      prices,
      category: null,
      active: true,
      translations: { en: null, it: null, sq: null },
    });
  });

  it('trims translations, turns blank ones into null and always has all languages', () => {
    const { translations } = toService({ name: 'Cleaning', prices, translations: { it: ' Pulizia ', sq: '   ' } });
    expect(translations).toEqual({ en: null, it: 'Pulizia', sq: null });
  });

  it('keeps the category and the active flag that were sent', () => {
    expect(toService({ name: 'X', prices, category: 'Surgery', active: false })).toMatchObject({
      category: 'Surgery',
      active: false,
    });
  });
});

describe('toServiceChanges', () => {
  it('contains only what was sent', () => {
    expect(toServiceChanges({ active: false })).toEqual({ active: false });
  });

  it('cleans translations when they are sent', () => {
    expect(toServiceChanges({ translations: { en: ' Cleaning ' } })).toEqual({
      translations: { en: 'Cleaning', it: null, sq: null },
    });
  });

  it('turns null translations into all-null ones', () => {
    expect(toServiceChanges({ translations: null })).toEqual({ translations: { en: null, it: null, sq: null } });
  });
});
