// Headless tests for the factory size word (Sam, Nov 30).
// Run: node --test test/  (or npm test)
import test from 'node:test';
import assert from 'node:assert/strict';
import { sizeWord } from '../js/factory-size.js';

test('7x7 to 8x8 is Medium, either side is Small or Large', () => {
  // Exactly 7x7 (area 49) and exactly 8x8 (area 64) are Medium.
  assert.equal(sizeWord({ min: 7, max: 7 }, { min: 7, max: 7 }), 'Medium');
  assert.equal(sizeWord({ min: 8, max: 8 }, { min: 8, max: 8 }), 'Medium');
  // Just under 49 is Small, just over 64 is Large.
  assert.equal(sizeWord({ min: 6, max: 6 }, { min: 8, max: 8 }), 'Small');
  assert.equal(sizeWord({ min: 8, max: 8 }, { min: 8.2, max: 8.2 }), 'Large');
});

test('the midpoint of each range is the representative size', () => {
  // Intro: width 3–8, height 6–12 → mid 5.5x9, area 49.5 → Medium.
  assert.equal(sizeWord({ min: 3, max: 8 }, { min: 6, max: 12 }), 'Medium');
  // Survival 1: width 4–6, height 7–11 → mid 5x9, area 45 → Small.
  assert.equal(sizeWord({ min: 4, max: 6 }, { min: 7, max: 11 }), 'Small');
  // Friends: width 4–9, height 6–14 → mid 6.5x10, area 65 → Large.
  assert.equal(sizeWord({ min: 4, max: 9 }, { min: 6, max: 14 }), 'Large');
});

test('area, not one dimension, decides — a tall narrow board and a short wide one with the same area read the same', () => {
  // Both are 6x10 (area 60) → Medium, though one is tall and one wide.
  assert.equal(sizeWord({ min: 4, max: 8 }, { min: 10, max: 10 }), 'Medium');
  assert.equal(sizeWord({ min: 10, max: 10 }, { min: 4, max: 8 }), 'Medium');
  // A 21x16 board (The End) is Large.
  assert.equal(sizeWord({ min: 21, max: 21 }, { min: 16, max: 16 }), 'Large');
});
