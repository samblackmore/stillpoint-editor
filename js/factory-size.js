// The board size word for a factory card (Sam, Nov 30): Small /
// Medium / Large, from the area of the board at the midpoint of its
// width and height ranges. 7x7 (area 49) to 8x8 (area 64) is Medium;
// a smaller area is Small, a larger area is Large. The midpoint is
// the representative size for a range (a factory rolls a size in its
// range per level), and area — not one dimension — is what makes a
// board feel big, so a tall narrow board and a short wide one with
// the same area read the same. No imports, so the node tests can
// import this directly.

export function sizeWord(width, height) {
  const midW = (width.min + width.max) / 2;
  const midH = (height.min + height.max) / 2;
  const area = midW * midH;
  if (area < 49) return 'Small';
  if (area <= 64) return 'Medium';
  return 'Large';
}
