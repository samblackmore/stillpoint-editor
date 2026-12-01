// Headless tests for the factory relative shades (Sam, Nov 30).
// Run: node --test test/  (or npm test)
import test from 'node:test';
import assert from 'node:assert/strict';
import { darken, lighten } from '../js/factory-color.js';

// The card uses 60% in each direction (bumped from 40% in v72 for
// more contrast) and 80% for the icons (whiter than the values).
const X = 0.6;
const ICON_X = 0.8;

test('darken moves each channel toward black by the fraction', () => {
  // Friends blue #567AA1 (86, 122, 161) × 0.4 → (34, 49, 64).
  assert.equal(darken('#567AA1', X), '#223140');
  // Ordered purple #8F78AF (143, 120, 175) × 0.4 → (57, 48, 70).
  assert.equal(darken('#8F78AF', X), '#393046');
  // 0 means unchanged, 1 means black.
  assert.equal(darken('#567AA1', 0), '#567aa1');
  assert.equal(darken('#567AA1', 1), '#000000');
});

test('lighten moves each channel toward white by the fraction', () => {
  // Friends blue #567AA1 → (86 + 0.6×169, 122 + 0.6×133, 161 + 0.6×94).
  assert.equal(lighten('#567AA1', X), '#bbcad9');
  // Ordered purple #8F78AF → (143 + 0.6×112, 120 + 0.6×135, 175 + 0.6×80).
  assert.equal(lighten('#8F78AF', X), '#d2c9df');
  // 0 means unchanged, 1 means white.
  assert.equal(lighten('#567AA1', 0), '#567aa1');
  assert.equal(lighten('#567AA1', 1), '#ffffff');
});

test('the icon shade is whiter than the value shade, but not white', () => {
  // Friends: values #bbcad9, icons #dde4ec.
  assert.equal(lighten('#567AA1', ICON_X), '#dde4ec');
  // Ordered: values #d2c9df, icons #e9e4ef.
  assert.equal(lighten('#8F78AF', ICON_X), '#e9e4ef');
});

test('it accepts a hex without the # and falls back for junk', () => {
  assert.equal(darken('567AA1', X), '#223140');
  assert.equal(lighten('567AA1', X), '#bbcad9');
  assert.equal(darken('not-a-colour', X), '#000000');
  assert.equal(lighten('not-a-colour', X), '#ffffff');
  assert.equal(darken('', X), '#000000');
  assert.equal(lighten('', X), '#ffffff');
});
