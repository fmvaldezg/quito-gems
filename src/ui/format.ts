import { TEXT } from './text';

/** Escape outside text before putting it in HTML. */
export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
}

/** A number in the current language: 1,234.5 in English, 1.234,5 in Spanish. */
export function fmt(v: number, decimals: number): string {
  return v.toLocaleString(TEXT.locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** "12.5" + "% of …" -> "12.5% of …"; "3.1" + "parks per km²" -> "3.1 parks per km²". */
export function withUnit(n: string, unit: string): string {
  return n + (unit.startsWith('%') ? '' : ' ') + unit;
}

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };

/** A moment as a date in the current language: "16 December 2026", "16 de diciembre de 2026". */
export function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString(TEXT.locale, DAY);
}

/** A calendar day given as "2026-12-16", in the current language, whatever the time zone. */
export function fmtDay(iso: string): string {
  const ms = Date.parse(iso.slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(ms) ? new Date(ms).toLocaleDateString(TEXT.locale, { ...DAY, timeZone: 'UTC' }) : iso;
}
