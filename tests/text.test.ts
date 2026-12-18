import { afterEach, describe, expect, it } from 'vitest';
import { fmt, fmtDate, fmtDay } from '../src/ui/format';
import { DEFAULT_LANG, LANG, setLang, TEXT, type Text } from '../src/ui/text';

afterEach(() => setLang(DEFAULT_LANG));

/** Every string in a text table, by path; functions are called with sample arguments. */
function leaves(t: unknown, path = ''): [string, string][] {
  if (typeof t === 'string') return [[path, t]];
  if (typeof t === 'function') return [[path, String((t as (...a: unknown[]) => unknown)(3, 'x', 'y'))]];
  if (Array.isArray(t)) return t.flatMap((v, i) => leaves(v, `${path}[${i}]`));
  if (t && typeof t === 'object') return Object.entries(t).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
  return [];
}

const table = (l: 'es' | 'en'): Text => {
  setLang(l);
  return TEXT;
};

describe('languages', () => {
  it('opens in Spanish', () => {
    expect(DEFAULT_LANG).toBe('es');
    expect(LANG).toBe('es');
    expect(TEXT.title).toBe('Vivir en Quito');
  });

  it('switches every reader of TEXT', () => {
    setLang('en');
    expect(TEXT.title).toBe('Quito Gems');
    setLang('es');
    expect(TEXT.modes.hex).toBe('Hexágonos');
  });

  it('has the same strings in both languages, with none left in English', () => {
    const en = new Map(leaves(table('en')));
    const es = new Map(leaves(table('es')));
    expect([...es.keys()].sort()).toEqual([...en.keys()].sort());
    // Names and words that are the same in both languages.
    const same = new Set(['attribution', 'mitAttribution', 'placeIn', 'modes.barrio', 'preparing.barrio', 'side', 'popup.unnamedPlace']);
    const untranslated = [...es].filter(([k, v]) => v === en.get(k) && !same.has(k)).map(([k]) => k);
    expect(untranslated).toEqual([]);
    for (const [k, v] of es) expect(v.trim(), k).not.toBe('');
  });

  it('writes numbers and dates in the current language', () => {
    setLang('es');
    expect(fmt(1234.5, 1)).toBe('1.234,5');
    expect(fmt(12, 0)).toBe('12');
    expect(fmtDay('2026-12-16')).toBe('16 de diciembre de 2026');
    expect(fmtDate(Date.UTC(2026, 6, 1, 12))).toBe('1 de julio de 2026');
    setLang('en');
    expect(fmt(1234.5, 1)).toBe('1,234.5');
    expect(fmtDay('2026-12-16')).toBe('December 16, 2026');
  });

  it('keeps a malformed day as given', () => {
    expect(fmtDay('soon')).toBe('soon');
  });

  it('names barrio sides in Spanish', () => {
    setLang('es');
    expect(TEXT.side('north')).toBe('(norte)');
    expect(TEXT.side('west')).toBe('(oeste)');
    expect(TEXT.side(2)).toBe('(2)');
  });
});
