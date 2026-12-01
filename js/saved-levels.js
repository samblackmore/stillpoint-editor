// Saved levels — a personal collection of levels worth keeping,
// stored in localStorage (Sam, Nov 30). A saved level is the level
// JSON itself (self-contained: the app loads it natively, immune to
// generator changes) plus metadata: where it came from (factory +
// seed), how it played (moves + walls to complete), and when it was
// saved. The collection is exported as one JSON file to share with
// Gubbins, who commits it to saved-levels/ in the repo. (A public
// save — anyone saving straight into the repo — would need the Vercel
// function + PR flow instead; that's on hold for now.)
//
// No imports, so the node tests can import this directly.

export const SAVED_LEVELS_KEY = 'stillpoint-saved-levels';

// The storage backend. Defaults to localStorage in the browser; tests
// pass a fake. Guarded — private mode / file:// can throw.
function storageOrNull(storage) {
  if (storage) return storage;
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function readSavedLevels(storage) {
  const store = storageOrNull(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(SAVED_LEVELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

export function writeSavedLevels(levels, storage) {
  const store = storageOrNull(storage);
  if (!store) return false;
  try { store.setItem(SAVED_LEVELS_KEY, JSON.stringify(levels)); return true; }
  catch { return false; }
}

// The id is the level's identity: factory + seed for generated levels
// (the same pair always generates the same level), kind + seed for
// daily/random, a grid hash for editor drafts. Re-saving the same
// level updates its entry instead of duplicating it.
export function savedLevelId(meta, def) {
  if (meta?.factory && meta?.seed) return `${meta.factory}-${meta.seed}`;
  if (meta?.seed) return `${meta?.kind || 'level'}-${meta.seed}`;
  const grid = JSON.stringify(def?.grid || []);
  let hash = 0;
  for (let i = 0; i < grid.length; i++) hash = (hash * 31 + grid.charCodeAt(i)) >>> 0;
  return `level-${hash.toString(36)}`;
}

// Build a saved entry from the live game + its meta. The level is a
// clean JSON copy of the level def (grid, objectives, colour, ...), so
// it loads back exactly. moves/walls are the stats at save time;
// completed is true only when the level was won.
export function buildSavedLevelEntry(game, meta) {
  const def = game.def || {};
  const level = JSON.parse(JSON.stringify(def));
  const id = savedLevelId(meta, def);
  const factoryName = meta?.factoryName || meta?.factory || '';
  const seed = meta?.seed || null;
  return {
    id,
    name: meta?.name || (factoryName ? `${factoryName} · seed ${seed}` : `Saved level ${id}`),
    factory: meta?.factory || null,
    factoryName,
    seed,
    level,
    moves: game.turn ?? 0,
    walls: game.wallsBuilt ?? 0,
    completed: game.status === 'won',
    savedAt: new Date().toISOString(),
  };
}

export function upsertSavedLevel(entry, storage) {
  const levels = readSavedLevels(storage);
  const i = levels.findIndex((l) => l.id === entry.id);
  if (i >= 0) levels[i] = entry;
  else levels.push(entry);
  writeSavedLevels(levels, storage);
  return levels;
}

export function removeSavedLevel(id, storage) {
  const levels = readSavedLevels(storage).filter((l) => l.id !== id);
  writeSavedLevels(levels, storage);
  return levels;
}

export function findSavedLevel(id, storage) {
  return readSavedLevels(storage).find((l) => l.id === id) || null;
}

// The export: one JSON file with the whole collection, to share with
// Gubbins for committing to saved-levels/ in the repo.
export function exportCollection(levels) {
  return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), levels }, null, 1) + '\n';
}
