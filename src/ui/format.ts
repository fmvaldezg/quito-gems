/** Escape outside text before putting it in HTML. */
export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
}

export function fmt(v: number, decimals: number): string {
  return v.toLocaleString('en', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** "12.5" + "% of …" -> "12.5% of …"; "3.1" + "parks per km²" -> "3.1 parks per km²". */
export function withUnit(n: string, unit: string): string {
  return n + (unit.startsWith('%') ? '' : ' ') + unit;
}
