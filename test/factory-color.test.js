// Headless tests for the factory dark colour (Sam, Nov 30).
// Run: node --test test/  (or npm test)
import test from 'node:test';
import assert from 'node:assert/strict';
import { darkenToBlack } from '../js/factory-color.js';

test('0.8 of the way to black means each channel times 0.2', () => {
  // Friends/Waypoints blue #567AA1 (86, 122, 161) → (17, 24, 32).
  assert.equal(darkenToBlack('#567AA1'), '#111820');
  // Ordered purple #8F78AF (143, 120, 175) → (29, 24, 35).
  assert.equal(darkenToBlack('#8F78AF'), '#1d1823');
  // White 0.8 to black is 51 per channel.
  assert.equal(darkenToBlack('#ffffff'), '#333333');
  // Black stays black.
  assert.equal(darkenToBlack('#000000'), '#000000');
});

test('it accepts a hex without the # and falls back to black for junk', () => {
  assert.equal(darkenToBlack('567AA1'), '#111820');
  assert.equal(darkenToBlack('not-a-colour'), '#000000');
  assert.equal(darkenToBlack(''), '#000000');
});

test('the amount is the fraction of the way to black', () => {
  // Halfway to black from white is 128 per channel (0x80).
  assert.equal(darkenToBlack('#ffffff', 0.5), '#808080');
  // 0 means unchanged.
  assert.equal(darkenToBlack('#567AA1', 0), '#567aa1');
});
