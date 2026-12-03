// Random level generator — a port of LevelFactory.TryGenerate, with the
// one deliberate change that it runs on a seeded RNG (see rng.js) instead of
// UnityEngine.Random, so generated levels are reproducible from a seed.
//
// Wall placement: a few seeds are scattered, then each cell becomes a wall
// with a 1-in-(2 * distance-to-nearest-seed) chance, so walls cluster
// around the seeds. Everything else is placed by rejection sampling with
// minimum-separation rules (LayoutCells), retrying the whole level up to
// 100 times when a placement fails.
import { T } from './types.js?v=82';
import { RNG } from './rng.js?v=82';
import { Nav, ORIENTATION, neighbours } from './nav.js?v=82';

const DENSITY = { VerySparse: 1.5, Sparse: 1.3, Normal: 1, Dense: 0.75 };

// Sensible defaults (a typical early chapter). The live config lives in
// generator-config.json so it can be tuned without touching code.
export const DEFAULT_CONFIG = {
  width: { min: 6, max: 9 },
  height: { min: 6, max: 9 },
  wallSeedCount: { min: 2, max: 4 },
  wallDensity: 'Normal',
  playerCount: 1,
  enemyCount: { min: 0, max: 2 },
  bombEnemyCount: { min: 0, max: 1 },
  bombEnemy6Count: { min: 0, max: 0 },
  bombEnemy9Count: { min: 0, max: 0 },
  pullEnemyCount: { min: 0, max: 0 },
  diggerCount: { min: 0, max: 1 },
  floodCount: { min: 0, max: 0 },
  endPoints: { min: 1, max: 2, mustCollectAtLeast: 1, canCollectNoMoreThan: 0 },
  lures: { min: 0, max: 1, mustCollectAtLeast: 0, canCollectNoMoreThan: 0 },
  collectables: { min: 0, max: 2, mustCollectAtLeast: 0, canCollectNoMoreThan: 0, mustCollectAll: true },
  snow: { min: 0, max: 0 },
  survivalTurnCount: { min: 0, max: 0 },
  edgeBottom: false,
  edgeTop: false,
  edgeLeft: false,
  edgeRight: false,
  orderObjective: false,
  // Which screen edge(s) the pins (the safe zone) run along.
  // 'bottom' is the hand-made behaviour (a full pin row along the
  // bottom). 'random' rolls one of the pin-edge sets below per level —
  // a factory can deviate from its chapter this way for better
  // randomized playability (Sam, Nov 28, Ordered Diamonds first).
  pinEdges: 'bottom',
  // Where the player characters spawn. 'random' is the current
  // behaviour (the middle third of the board). 'away' spawns them
  // on the opposite side from the pins, within 20% of that edge
  // (Sam, Dec 1) — so if the pins are on the right, the players
  // start on the left, a few rows in on a big board, right on the
  // far edge on a small one.
  spawnPosition: 'random',
};

function rv(rng, { min, max }) {
  return rng.rangeInt(min, max);
}

class Layout {
  constructor(rng, width, height) {
    this.rng = rng;
    this.width = width;
    this.height = height;
    this.quadrant = 0;
    this.cells = Array.from({ length: height }, () => new Array(width).fill(T.EMPTY));
  }

  randomBox() {
    return [this.rng.rangeInt(0, this.width - 1), this.rng.rangeInt(0, this.height - 1)];
  }

  randomInnerBox() {
    const tw = Math.floor(this.width / 3);
    const th = Math.floor(this.height / 3);
    return [this.rng.rangeInt(tw, tw * 2 - 1), this.rng.rangeInt(th, th * 2 - 1)];
  }

  // A random cell within 20% of one screen edge (Sam, Dec 1, spawn
  // position 'away'). The band is depth rows/cols from the edge —
  // on a small board that's just the far edge itself, on a big
  // board it's a few rows in. JSON row 0 is the screen bottom (the
  // renderer Y-flips), so screen 'bottom' is rows [0, depth) and
  // screen 'top' is rows [height - depth, height).
  randomBand(edge) {
    const dim = edge === 'top' || edge === 'bottom' ? this.height : this.width;
    const depth = Math.max(1, Math.round(0.2 * dim));
    if (edge === 'bottom') return [this.rng.rangeInt(0, this.width - 1), this.rng.rangeInt(0, depth - 1)];
    if (edge === 'top') return [this.rng.rangeInt(0, this.width - 1), this.rng.rangeInt(this.height - depth, this.height - 1)];
    if (edge === 'left') return [this.rng.rangeInt(0, depth - 1), this.rng.rangeInt(0, this.height - 1)];
    return [this.rng.rangeInt(this.width - depth, this.width - 1), this.rng.rangeInt(0, this.height - 1)];
  }

  randomQuadrant() {
    const available = [0, 1, 2, 3].filter((q) => q !== this.quadrant);
    this.quadrant = available[this.rng.rangeInt(0, 2)];
    const hw = Math.floor(this.width / 2);
    const hh = Math.floor(this.height / 2);
    let minX, maxX, minY, maxY;
    if (this.quadrant === 0) [minX, maxX, minY, maxY] = [0, hw, 0, hh];
    else if (this.quadrant === 1) [minX, maxX, minY, maxY] = [hw, this.width, 0, hh];
    else if (this.quadrant === 2) [minX, maxX, minY, maxY] = [0, hw, hh, this.height];
    else [minX, maxX, minY, maxY] = [hw, this.width, hh, this.height];
    return [this.rng.rangeInt(minX, maxX - 1), this.rng.rangeInt(minY, maxY - 1)];
  }

  // Port of LevelFactory.LayoutCells. Separation distances are measured by
  // Dijkstra flood from the candidate cell, walls excluded.
  layoutCells(type, layoutFn, count, { mustBePlacedOnEmpty = true, separation = null } = {}) {
    for (let i = 0; i < count; i++) {
      let placed = false;
      for (let attempt = 0; attempt < 100 && !placed; attempt++) {
        const [x, y] = layoutFn();
        if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
        if (this.cells[y][x] === T.PIN) continue; // the pin row is sacred
        if (this.cells[y][x] === type) continue;
        if (mustBePlacedOnEmpty && this.cells[y][x] !== T.EMPTY) continue;
        if (separation) {
          const nav = new Nav(this.height, this.width, ORIENTATION.HORIZONTAL, (r, c) => {
            const t = this.cells[r][c];
            return t === T.EMPTY ? [] : [t];
          });
          const maxDist = Math.max(...Object.values(separation));
          const flooded = nav.flood(
            [],
            { [T.WALL]: -1 },
            y, x, maxDist
          );
          const tooClose = Object.entries(separation).some(([sepType, sepDist]) =>
            flooded.some(
              (f) =>
                this.cells[f.row][f.col] === Number(sepType) && f.distance <= sepDist
            )
          );
          if (tooClose) continue;
        }
        this.cells[y][x] = type;
        placed = true;
      }
      if (!placed) return false;
    }
    return true;
  }
}

// Pin-edge sets for pinEdges: 'random' (Sam, Nov 28). One edge (top,
// bottom, left or right), two edges (left+right or top+bottom), or
// all four. The edges are screen edges — JSON row 0 is the bottom on
// screen (the renderer Y-flips), so 'bottom' is JSON row 0 and 'top'
// is JSON row h-1.
export const PIN_EDGE_SETS = [
  ['bottom'],
  ['top'],
  ['left'],
  ['right'],
  ['left', 'right'],
  ['top', 'bottom'],
  ['top', 'bottom', 'left', 'right'],
];

// Pin-edge sets for pinEdges: 'random-single' (Sam, Dec 1). Only
// the four single edges — one side per level, never a pair and
// never all four.
export const PIN_EDGE_SINGLE_SETS = [
  ['bottom'],
  ['top'],
  ['left'],
  ['right'],
];

// Fixed pin-edge sets, by the pinEdges value a factory can carry.
// 'bottom' is the hand-made behaviour; 'random' rolls one of
// PIN_EDGE_SETS per level and 'random-single' rolls one of
// PIN_EDGE_SINGLE_SETS (a single side only); the rest pin the safe
// zone to exactly those edges every time (the factory editor offers
// them as radio buttons, Sam Nov 28).
export const PIN_EDGE_MAP = {
  bottom: ['bottom'],
  top: ['top'],
  left: ['left'],
  right: ['right'],
  'left+right': ['left', 'right'],
  'top+bottom': ['top', 'bottom'],
  all: ['top', 'bottom', 'left', 'right'],
};

// The screen edges a pinEdges value puts pins on. 'random' and
// 'random-single' return null — the set is rolled per level, so
// there is no fixed answer.
export function pinEdgesFor(value) {
  if (value === 'random' || value === 'random-single') return null;
  return PIN_EDGE_MAP[value] || PIN_EDGE_MAP.bottom;
}

// The edge to spawn on for spawnPosition 'away' (Sam, Dec 1): the
// opposite side from the pins. A single pin edge has one opposite;
// a pair of opposite pin edges (left+right or top+bottom) spawns
// near a randomly chosen perpendicular edge; all four pin edges
// has no away side, so null — the spawn falls back to random.
const OPPOSITE_EDGE = { bottom: 'top', top: 'bottom', left: 'right', right: 'left' };
export function awayEdgeFor(edges, rng) {
  if (!edges || edges.length === 0) return null;
  if (edges.length === 1) return OPPOSITE_EDGE[edges[0]] || null;
  if (edges.length === 2) {
    const set = new Set(edges);
    if (set.has('left') && set.has('right')) return rng.rangeInt(0, 1) === 0 ? 'top' : 'bottom';
    if (set.has('top') && set.has('bottom')) return rng.rangeInt(0, 1) === 0 ? 'left' : 'right';
  }
  return null;
}

// Place a pin ring along one screen edge of the layout. If that edge
// is an EDGE border (from the edge flags), the pins sit one cell in —
// edgeTop is JSON row 0 (the bottom on screen), edgeBottom is JSON
// row h-1 (the top on screen). EDGE cells are never overwritten.
function placePinsOnEdge(layout, edge, cfg) {
  const W = layout.width;
  const H = layout.height;
  if (edge === 'bottom') {
    const r = cfg.edgeTop ? 1 : 0;
    for (let x = 0; x < W; x++) if (layout.cells[r][x] !== T.EDGE) layout.cells[r][x] = T.PIN;
  } else if (edge === 'top') {
    const r = cfg.edgeBottom ? H - 2 : H - 1;
    for (let x = 0; x < W; x++) if (layout.cells[r][x] !== T.EDGE) layout.cells[r][x] = T.PIN;
  } else if (edge === 'left') {
    const c = cfg.edgeLeft ? 1 : 0;
    for (let r = 0; r < H; r++) if (layout.cells[r][c] !== T.EDGE) layout.cells[r][c] = T.PIN;
  } else if (edge === 'right') {
    const c = cfg.edgeRight ? W - 2 : W - 1;
    for (let r = 0; r < H; r++) if (layout.cells[r][c] !== T.EDGE) layout.cells[r][c] = T.PIN;
  }
}

function tryGenerate(rng, cfg, color) {
  const width = rv(rng, cfg.width);
  const height = rv(rng, cfg.height);
  const layout = new Layout(rng, width, height);
  // Survival mode is decided up front — the roll is here, before any
  // terrain, so the board and the objectives agree for any config.
  // A level is survival-mode when it has turns to survive and no
  // collect objective is possible (no must-collect in the config).
  const survival = rv(rng, cfg.survivalTurnCount);
  const couldCollect =
    cfg.endPoints.mustCollectAtLeast > 0 ||
    cfg.collectables.mustCollectAtLeast > 0 ||
    (cfg.collectables.mustCollectAll !== false && cfg.collectables.max > 0) ||
    cfg.lures.mustCollectAtLeast > 0;
  const survivalMode = survival > 0 && !couldCollect;
  const density = DENSITY[cfg.wallDensity] ?? 1;
  const wallSeeds = Array.from({ length: rv(rng, cfg.wallSeedCount) }, () => layout.randomBox());

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const closest = Math.min(
        ...wallSeeds.map(([sx, sy]) => Math.hypot(sx - x, sy - y))
      );
      const n = Math.round(2 * closest * density);
      layout.cells[y][x] = rng.chanceOneIn(n) ? T.WALL : T.EMPTY;
    }
  }

  // Optional Edge border. Row 0 is the top of the screen (same as the
  // level JSON), so "top" is the first row and "bottom" the last.
  if (cfg.edgeTop) {
    layout.cells.unshift(new Array(layout.width).fill(T.EMPTY));
    layout.height++;
  }
  if (cfg.edgeBottom) {
    layout.cells.push(new Array(layout.width).fill(T.EMPTY));
    layout.height++;
  }
  if (cfg.edgeLeft) {
    for (const row of layout.cells) row.unshift(T.EMPTY);
    layout.width++;
  }
  if (cfg.edgeRight) {
    for (const row of layout.cells) row.push(T.EMPTY);
    layout.width++;
  }
  if (cfg.edgeTop) layout.cells[0].fill(T.EDGE);
  if (cfg.edgeBottom) layout.cells[layout.height - 1].fill(T.EDGE);
  if (cfg.edgeLeft) for (const row of layout.cells) row[0] = T.EDGE;
  if (cfg.edgeRight) for (const row of layout.cells) row[layout.width - 1] = T.EDGE;

  // The pin edges, for the player spawn position (Sam, Dec 1):
  // in survival mode the enemy pins run along the bottom, and
  // otherwise it's the rolled/chosen pin edges below.
  let pinEdgesForSpawn = null;
  if (survivalMode) {
    // Survival mode: enemy pins along the bottom edge only, and nothing
    // else (Sam, Nov 28) — no edge cells anywhere. Unity's five
    // survival-only levels are ringed with edge cells, but the
    // ObjectivesBox flips a level's pins into enemy pins while a
    // survival timer runs — a red pin that catches the drifter, turning
    // safe once the required turn count is reached — and Sam wants just
    // the pins. The bottom row (JSON row 0) is enemy pins; the rest of
    // the board is open. The drifter beelines for the pins and the player
    // walls it off to survive N turns, then walks it onto a (now safe)
    // pin.
    for (let x = 0; x < layout.width; x++) {
      layout.cells[0][x] = T.ENEMY_PIN;
    }
    pinEdgesForSpawn = ['bottom'];
  } else {
    // Pins: the drifter's destination — in the hand-made levels it's
    // a full row of pin rings along the bottom edge of the screen, and
    // ReachEdge ("reach safe zone") is the ending on 207 of 231 of
    // them. Placed after the walls and the edge border, so the pin
    // row overwrites walls there (as in the hand-made levels, where
    // the pin row is clear) but never edge cells. Items are laid out
    // after this, and layoutCells never overwrites a pin (see above).
    // pinEdges 'bottom' is that hand-made behaviour. pinEdges
    // 'random' rolls a pin-edge set per level instead (see
    // PIN_EDGE_SETS) — the pins can run along any one edge, a pair
    // of opposite edges, or all four, so the drifter's destination
    // moves around the board. 'random-single' rolls one of the four
    // single edges only (see PIN_EDGE_SINGLE_SETS). A fixed pinEdges
    // value ('top', 'left+right', 'all', …) pins the safe zone to
    // exactly those edges every time (see PIN_EDGE_MAP).
    const edges = cfg.pinEdges === 'random'
      ? PIN_EDGE_SETS[rng.rangeInt(0, PIN_EDGE_SETS.length - 1)]
      : cfg.pinEdges === 'random-single'
        ? PIN_EDGE_SINGLE_SETS[rng.rangeInt(0, PIN_EDGE_SINGLE_SETS.length - 1)]
        : pinEdgesFor(cfg.pinEdges);
    for (const edge of edges) placePinsOnEdge(layout, edge, cfg);
    pinEdgesForSpawn = edges;
  }

  // Player spawn position (Sam, Dec 1). 'random' is the current
  // behaviour (the middle third of the board). 'away' spawns every
  // player on the opposite side from the pins, within 20% of that
  // edge — if the pins are on the right, the players start on the
  // left. The away edge is rolled once per level (a pair of pin
  // edges picks a perpendicular edge at random); all four pin edges
  // has no away side, so it falls back to random. The EDGE
  // separation is 1 instead of 3 here — the player is meant to be
  // near an edge, so a one-cell buffer from a lethal edge border
  // is enough, and it keeps the spawn placeable when the opposite
  // edge is itself an edge border.
  let playerSpawnFn = () => layout.randomInnerBox();
  let playerSeparation = survivalMode ? {} : { [T.EDGE]: 3 };
  if (cfg.spawnPosition === 'away') {
    const awayEdge = awayEdgeFor(pinEdgesForSpawn, rng);
    if (awayEdge) {
      playerSpawnFn = () => layout.randomBand(awayEdge);
      if (!survivalMode) playerSeparation = { [T.EDGE]: 1 };
    }
  }

  const ok =
    layout.layoutCells(T.PLAYER, playerSpawnFn, cfg.playerCount, {
      mustBePlacedOnEmpty: false,
      // In survival mode the drifter starts next to the ring — that IS the
      // game (wall it off or it walks into the void) — so no separation
      // from the edge there. Any separation is unsatisfiable on a small
      // ringed board anyway (every interior cell is 1 from the ring).
      separation: playerSeparation,
    }) &&
    layout.layoutCells(T.ENEMY, () => layout.randomBox(), rv(rng, cfg.enemyCount), {
      separation: { [T.PLAYER]: 3 },
    }) &&
    layout.layoutCells(T.PULL, () => layout.randomInnerBox(), rv(rng, cfg.pullEnemyCount), {
      separation: { [T.PLAYER]: 1 },
    }) &&
    layout.layoutCells(T.BOMB, () => layout.randomBox(), rv(rng, cfg.bombEnemyCount), {
      mustBePlacedOnEmpty: false,
      separation: { [T.BOMB6]: 2, [T.BOMB9]: 2, [T.PLAYER]: 1, [T.EDGE]: 1 },
    }) &&
    layout.layoutCells(T.BOMB6, () => layout.randomBox(), rv(rng, cfg.bombEnemy6Count), {
      mustBePlacedOnEmpty: false,
      separation: { [T.BOMB]: 2, [T.BOMB9]: 2, [T.PLAYER]: 1, [T.EDGE]: 1 },
    }) &&
    layout.layoutCells(T.BOMB9, () => layout.randomBox(), rv(rng, cfg.bombEnemy9Count), {
      mustBePlacedOnEmpty: false,
      separation: { [T.BOMB]: 2, [T.BOMB6]: 2, [T.PLAYER]: 1, [T.EDGE]: 1 },
    }) &&
    layout.layoutCells(T.ENDPOINT, () => layout.randomQuadrant(), rv(rng, cfg.endPoints), {
      separation: { [T.EDGE]: 1, [T.PLAYER]: 1 },
    }) &&
    layout.layoutCells(T.LURE, () => layout.randomQuadrant(), rv(rng, cfg.lures), {
      separation: { [T.PLAYER]: 1, [T.ENDPOINT]: 2 },
    }) &&
    layout.layoutCells(T.SNOW, () => layout.randomQuadrant(), rv(rng, cfg.snow)) &&
    layout.layoutCells(T.DIGGER, () => layout.randomBox(), rv(rng, cfg.diggerCount), {
      mustBePlacedOnEmpty: false,
    }) &&
    layout.layoutCells(T.FLOOD, () => layout.randomBox(), rv(rng, cfg.floodCount), {
      separation: { [T.PLAYER]: 3 },
    }) &&
    layout.layoutCells(T.COLLECTABLE, () => layout.randomBox(), rv(rng, cfg.collectables), {
      // A diamond next to a lure can't be picked up without the Drifter
      // dying (Sam, Nov 28): the drifter routes to the lure, so a diamond
      // on the lure's doorstep is a trap, not a pickup. Keep diamonds a
      // full cell away from lures (flood distance, so a wall between
      // them still counts as clear).
      separation: { [T.EDGE]: 2, [T.COLLECTABLE]: 2, [T.LURE]: 1 },
    });
  if (!ok) return null;

  // Every player must be able to reach the level's destination at the
  // start, and every collectable item must be reachable too — a drifter
  // with no path is lost on the first turn, and a sealed-off endpoint
  // or diamond can never be collected. Walls are scattered at random,
  // so a player can end up walled into a pocket (Caverns seed
  // v30b-stage-2-caverns-2 did exactly this); reject the level and let
  // generateLevel retry with fresh randomness.
  const dest = survivalMode ? T.ENEMY_PIN : T.PIN;
  const reachNav = new Nav(layout.height, layout.width, ORIENTATION.HORIZONTAL, (r, c) => {
    const t = layout.cells[r][c];
    return t === T.EMPTY ? [] : [t];
  });
  const reachable = new Set();
  let destReachable = true;
  for (let r = 0; r < layout.height; r++) {
    for (let c = 0; c < layout.width; c++) {
      if (layout.cells[r][c] !== T.PLAYER) continue;
      const flooded = reachNav.flood([], { [T.WALL]: -1 }, r, c, layout.width * layout.height);
      for (const f of flooded) reachable.add(`${f.row},${f.col}`);
      if (!flooded.some((f) => layout.cells[f.row][f.col] === dest)) destReachable = false;
    }
  }
  if (!destReachable) return null;
  for (let r = 0; r < layout.height; r++) {
    for (let c = 0; c < layout.width; c++) {
      const t = layout.cells[r][c];
      if ((t === T.ENDPOINT || t === T.COLLECTABLE) && !reachable.has(`${r},${c}`)) return null;
      // No diamond in either top corner (Sam, Nov 28): the hex-neighbour
      // parity leaves one top corner effectively cut off — the top-right
      // is reachable here but the top-left is not, and removing the top
      // row flips which one — so a diamond up there is uncollectible
      // even on a purely empty board. Both corners are excluded (the
      // bottom row is pins, so only the top two can hold a diamond).
      // Endpoints and lures are targets, so the Drifter routes to them
      // and can reach a corner; only diamonds are stranded there.
      if (t === T.COLLECTABLE && r === layout.height - 1 && (c === 0 || c === layout.width - 1)) return null;
    }
  }

  const collectObjectives = [];
  const endCount = layout.cells.flat().filter((t) => t === T.ENDPOINT).length;
  const colCount = layout.cells.flat().filter((t) => t === T.COLLECTABLE).length;
  const lureCount = layout.cells.flat().filter((t) => t === T.LURE).length;
  // The collect order is rolled here, before the pin rule below needs
  // it — a shuffled permutation of the diamonds' row-major indices
  // (the engine numbers diamonds in row-major order, and the displayed
  // number is CollectOrder.indexOf(rowMajorIndex) + 1, so the LAST
  // diamond to collect is CollectOrder[colCount - 1]).
  const collectOrder = cfg.orderObjective ? shuffledRange(rng, colCount) : [];

  // Only one diamond may neighbour a pin or an edge cell per level,
  // in any direction (Sam, Nov 29) — and in an ordered level that one
  // diamond must be the LAST in the collect order. A diamond against
  // the pins or the edge strands the rest: the Drifter collects it,
  // then routes onto the pin or edge on the next turn and the level
  // ends before the other diamonds can be collected in order. Pins
  // are T.PIN and the survival T.ENEMY_PIN; edge cells are T.EDGE.
  // (The placement separation already keeps diamonds two flood steps
  // from edges, so the edge half of this rule is a safety net — but
  // Sam asked for it explicitly, and it holds if that ever changes.)
  const diamonds = [];
  for (let r = 0; r < layout.height; r++) {
    for (let c = 0; c < layout.width; c++) {
      if (layout.cells[r][c] === T.COLLECTABLE) diamonds.push([r, c]);
    }
  }
  const pinAdjacent = diamonds
    .map((pos, i) => ({ rowMajor: i, pos }))
    .filter(({ pos: [r, c] }) =>
      neighbours(r, c, layout.height, layout.width, ORIENTATION.HORIZONTAL)
        .some(([nr, nc]) => layout.cells[nr][nc] === T.PIN || layout.cells[nr][nc] === T.ENEMY_PIN || layout.cells[nr][nc] === T.EDGE));
  if (pinAdjacent.length > 1) return null;
  if (cfg.orderObjective && pinAdjacent.length === 1
    && pinAdjacent[0].rowMajor !== collectOrder[colCount - 1]) return null;

  if (endCount > 0) {
    collectObjectives.push({
      ItemType: T.ENDPOINT,
      CollectAtLeast: cfg.endPoints.mustCollectAtLeast,
      CollectNoMoreThan: cfg.endPoints.canCollectNoMoreThan,
    });
  }
  if (colCount > 0) {
    collectObjectives.push({
      ItemType: T.COLLECTABLE,
      // "Must collect all" (the default) means every diamond in this
      // level — the count is rolled per level, so CollectAtLeast is
      // the number actually placed, not the factory's ≥. When it's
      // off, the ≥ value is the requirement, as before.
      CollectAtLeast: cfg.collectables.mustCollectAll !== false
        ? colCount : cfg.collectables.mustCollectAtLeast,
      CollectNoMoreThan: cfg.collectables.canCollectNoMoreThan,
    });
  }
  if (lureCount > 0) {
    collectObjectives.push({
      ItemType: T.LURE,
      CollectAtLeast: cfg.lures.mustCollectAtLeast,
      CollectNoMoreThan: cfg.lures.canCollectNoMoreThan,
    });
  }

  // ReachEdge ("reach safe zone") is the ending whenever the level has
  // pins — which is everywhere, including survival mode now that its
  // bottom row is enemy pins (they turn safe once the survival turns
  // are done, and the drifter walks onto one to finish). It sits
  // alongside the collect objectives on 207 of 231 hand-made levels:
  // you collect the things, then pin.
  return {
    grid: layout.cells,
    orientation: 0,
    sleeping: false,
    color: color || null,
    objectives: {
      ReachEdge: true,
      SurvivalTurnCount: survival,
      CollectItemObjectives: collectObjectives,
      CollectOrder: collectOrder,
    },
  };
}

function shuffledRange(rng, size) {
  const available = Array.from({ length: size }, (_, i) => i);
  const out = [];
  while (out.length < size) {
    out.push(available.splice(rng.rangeInt(0, available.length - 1), 1)[0]);
  }
  return out;
}

// Unity's RNG.RandomChapterColor (Scripts/Tools/RNG.cs): a random colour
// from the same HSV band the chapter colours live in — hue 0.4–0.9
// (cyan through magenta), saturation 0.3–0.5, value 0.5–0.7. Unity's
// LevelFactory keeps this as a commented-out alternative to the chapter
// colour (Color = RNG.RandomChapterColor()); the port uses it for
// generated levels with no factory, so a Random level (and the daily)
// gets a fresh chapter-style colour instead of the default blue.
export function randomChapterColor(rng) {
  const h = rng.rangeFloat(0.4, 0.9);
  const s = rng.rangeFloat(0.3, 0.5);
  const v = rng.rangeFloat(0.5, 0.7);
  return hsvToHex(h, s, v);
}

function hsvToHex(h, s, v) {
  // Standard HSV -> RGB, all components in [0, 1].
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  const [r, g, b] = [
    [v, t, p], [q, v, p], [p, v, t],
    [p, q, v], [t, p, v], [v, p, q],
  ][i % 6];
  const to255 = (x) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${to255(r)}${to255(g)}${to255(b)}`;
}

// Generate a level from a seed string/number and a config.
// `color` is the level's background colour (a factory's chapter colour);
// without one the level gets Unity's random chapter colour (above).
// Returns { level, seed } or null after 100 failed attempts.
export function generateLevel(seed, config = DEFAULT_CONFIG, color = null) {
  const rng = new RNG(seed);
  // The colour is drawn from a colour-only RNG derived from the seed,
  // so it is fixed per seed and the layout stream is untouched — a
  // daily keeps its layout, only its background colour changes.
  const levelColor = color || randomChapterColor(new RNG(`${seed}-color`));
  // Diggers and bombs are disabled for now (Sam, Nov 27 — neither
  // mechanic was ever settled in Unity). The counts are forced to zero
  // here, after the factory settings are merged in, so no factory or
  // the Default config can spawn one. The code stays — the layout
  // calls below, the character kinds, the editor tools — so either
  // mechanic can be revived by deleting this override.
  const cfg = {
    ...config,
    diggerCount: { min: 0, max: 0 },
    bombEnemyCount: { min: 0, max: 0 },
    bombEnemy6Count: { min: 0, max: 0 },
    bombEnemy9Count: { min: 0, max: 0 },
  };
  for (let attempt = 0; attempt < 100; attempt++) {
    const level = tryGenerate(rng, cfg, levelColor);
    if (level) return { level, seed };
  }
  return null;
}

// Today's daily puzzle seed, local time: "YYYY-MM-DD".
export function dailySeed(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
