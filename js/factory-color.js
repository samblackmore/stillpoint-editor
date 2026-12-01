// The dark version of a factory colour (Sam, Nov 30): the same RGB
// values moved 0.8 of the way to black — each channel times 0.2.
// Used for the card title, the feature values and the card border,
// so the text reads as a dark shade of the card's own colour instead
// of white. No imports, so the node tests can import this directly.

export function darkenToBlack(hex, amount = 0.8) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return '#000000';
  const n = parseInt(m[1], 16);
  const f = 1 - amount;
  const r = Math.round(((n >> 16) & 0xff) * f);
  const g = Math.round(((n >> 8) & 0xff) * f);
  const b = Math.round((n & 0xff) * f);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
