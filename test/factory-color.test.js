// Headless tests for the factory relative shades (Sam, Nov 30).
// Run: node --test test/  (or npm test)
import test from 'node:test';
import assert from 'node:assert/strict';
import { darken, lighten } from '../js/factory-color.js';

// The card uses 40% in each direction (top of Sam's 30–40% band —
// it gives the best contrast in the band).
const X = 0.4;

test('darken moves each channel toward black by the fraction', () => {
  // Friends blue #567AA1 (86, 122, 161) × 0.6 → (52, 73, 97).
  assert.equal(darken('#567AA1', X), '#344961');
  // Ordered purple #8F78AF (143, 120, 175) × 0.6 → (86, 72, 105).
  assert.equal(darken('#8F78AF', X), '#564869');
  // 0 means unchanged, 1 means black.
  assert.equal(darken('#567AA1', 0), '#567aa1');
  assert.equal(darken('#567AA1', 1), '#000000');
});

test('lighten moves each channel toward white by the fraction', () => {
  // Friends blue #567AA1 → (86 + 0.4×169, 122 + 0.4×133, 161 + 0.4×94).
  assert.equal(lighten('#567AA1', X), '#9aafc7');
  // Ordered purple #8F78AF → (143 + 0.4×112, 120 + 0.4×135, 175 + 0.4×80).
  assert.equal(lighten('#8F78AF', X), '#bcaecf');
  // 0 means unchanged, 1 means white.
  assert.equal(lighten('#567AA1', 0), '#567aa1');
  assert.equal(lighten('#567AA1', 1), '#ffffff');
});

test('it accepts a hex without the # and falls back for junk', () => {
  assert.equal(darken('567AA1', X), '#344961');
  assert.equal(lighten('567AA1', X), '#9aafc7');
  assert.equal(darken('not-a-colour', X), '#000000');
  assert.equal(lighten('not-a-colour', X), '#ffffff');
  assert.equal(darken('', X), '#000000');
  assert.equal(lighten('', X), '#ffffff');
});
