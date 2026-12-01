// Relative shades of a factory colour (Sam, Nov 30): the card title
// is a darker shade of the card's own background and the feature
// values are a lighter shade, both by the same fraction — so the
// text reads as a tonal range around the background instead of a
// fixed white or black. No imports, so the node tests can import
// this directly.

// Move `amount` (0–1) of the way from the colour toward black —
// each channel times (1 - amount).
export function darken(hex, amount) {
  return shift(hex, amount, 0);
}

// Move `amount` (0–1) of the way from the colour toward white —
// each channel toward 255 by the same fraction.
export function lighten(hex, amount) {
  return shift(hex, amount, 255);
}

function shift(hex, amount, target) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return target === 0 ? '#000000' : '#ffffff';
  const n = parseInt(m[1], 16);
  const ch = (v) => Math.round(v + amount * (target - v));
  const r = ch((n >> 16) & 0xff);
  const g = ch((n >> 8) & 0xff);
  const b = ch(n & 0xff);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
