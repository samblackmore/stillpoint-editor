// Headless tests for the saved-levels collection (Sam, Nov 30).
// Run: node --test test/  (or npm test)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAVED_LEVELS_KEY,
  readSavedLevels,
  writeSavedLevels,
  savedLevelId,
  buildSavedLevelEntry,
  upsertSavedLevel,
  removeSavedLevel,
  findSavedLevel,
  exportCollection,
} from '../js/saved-levels.js';

// A tiny in-memory stand-in for localStorage.
function fakeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function fakeGame(overrides = {}) {
  return {
    def: {
      grid: [[18, 18], [0, 3]],
      objectives: { ReachEdge: true },
      color: '#567AA1',
    },
    turn: 12,
    wallsBuilt: 5,
    status: 'won',
    ...overrides,
  };
}

const FRIENDS_META = {
  id: 'gen-200417614',
  name: 'Random level — seed 200417614 (Stage 6 — Friends)',
  kind: 'random',
  factory: 'stage-6-friends',
  seed: '200417614',
  factoryName: 'Stage 6 — Friends',
};

test('the id is factory + seed, so re-saving updates instead of duplicating', () => {
  assert.equal(savedLevelId(FRIENDS_META, fakeGame().def), 'stage-6-friends-200417614');
  assert.equal(savedLevelId({ kind: 'daily', seed: '2026-11-30' }, fakeGame().def), 'daily-2026-11-30');
  // A draft has no seed — the grid hash is its identity.
  const id = savedLevelId({ kind: 'draft' }, fakeGame().def);
  assert.ok(id.startsWith('level-'));
  assert.equal(id, savedLevelId({ kind: 'draft' }, fakeGame().def), 'the same grid gives the same id');
});

test('buildSavedLevelEntry captures the level JSON and the play stats', () => {
  const entry = buildSavedLevelEntry(fakeGame(), FRIENDS_META);
  assert.equal(entry.id, 'stage-6-friends-200417614');
  assert.equal(entry.factory, 'stage-6-friends');
  assert.equal(entry.factoryName, 'Stage 6 — Friends');
  assert.equal(entry.seed, '200417614');
  assert.equal(entry.moves, 12);
  assert.equal(entry.walls, 5);
  assert.equal(entry.completed, true);
  assert.ok(entry.savedAt);
  // The level is the level JSON itself, a clean copy of the def.
  assert.deepEqual(entry.level.grid, [[18, 18], [0, 3]]);
  assert.equal(entry.level.color, '#567AA1');
  assert.deepEqual(entry.level.objectives, { ReachEdge: true });
});

test('a mid-game save records partial stats and completed false', () => {
  const entry = buildSavedLevelEntry(fakeGame({ turn: 4, wallsBuilt: 2, status: 'playing' }), FRIENDS_META);
  assert.equal(entry.moves, 4);
  assert.equal(entry.walls, 2);
  assert.equal(entry.completed, false);
});

test('upsert adds, then updates the same level on re-save', () => {
  const store = fakeStorage();
  const first = buildSavedLevelEntry(fakeGame(), FRIENDS_META);
  upsertSavedLevel(first, store);
  assert.equal(readSavedLevels(store).length, 1);
  // A better playthrough of the same level replaces the entry.
  const better = buildSavedLevelEntry(fakeGame({ turn: 9, wallsBuilt: 3 }), FRIENDS_META);
  upsertSavedLevel(better, store);
  const levels = readSavedLevels(store);
  assert.equal(levels.length, 1, 'still one entry, not a duplicate');
  assert.equal(levels[0].moves, 9);
  assert.equal(levels[0].walls, 3);
  // A different level adds a second entry.
  const other = buildSavedLevelEntry(fakeGame(), { ...FRIENDS_META, seed: '123', factory: 'stage-3-waypoints', factoryName: 'Stage 3 — Waypoints' });
  upsertSavedLevel(other, store);
  assert.equal(readSavedLevels(store).length, 2);
});

test('remove deletes by id, find returns the entry', () => {
  const store = fakeStorage();
  const entry = buildSavedLevelEntry(fakeGame(), FRIENDS_META);
  upsertSavedLevel(entry, store);
  assert.equal(findSavedLevel(entry.id, store)?.moves, 12);
  removeSavedLevel(entry.id, store);
  assert.equal(readSavedLevels(store).length, 0);
  assert.equal(findSavedLevel(entry.id, store), null);
});

test('read returns [] on missing or corrupt storage', () => {
  const store = fakeStorage();
  assert.deepEqual(readSavedLevels(store), []);
  store.setItem(SAVED_LEVELS_KEY, 'not json{');
  assert.deepEqual(readSavedLevels(store), []);
  store.setItem(SAVED_LEVELS_KEY, JSON.stringify({ not: 'an array' }));
  assert.deepEqual(readSavedLevels(store), []);
});

test('exportCollection wraps the whole collection as one JSON file', () => {
  const store = fakeStorage();
  upsertSavedLevel(buildSavedLevelEntry(fakeGame(), FRIENDS_META), store);
  const levels = readSavedLevels(store);
  const json = exportCollection(levels);
  const parsed = JSON.parse(json);
  assert.equal(parsed.version, 1);
  assert.ok(parsed.exportedAt);
  assert.equal(parsed.levels.length, 1);
  assert.equal(parsed.levels[0].id, 'stage-6-friends-200417614');
  assert.deepEqual(parsed.levels[0].level.grid, [[18, 18], [0, 3]]);
});

test('writeSavedLevels round-trips through the storage key', () => {
  const store = fakeStorage();
  assert.equal(writeSavedLevels([{ id: 'x' }], store), true);
  assert.deepEqual(JSON.parse(store.getItem(SAVED_LEVELS_KEY)), [{ id: 'x' }]);
});
