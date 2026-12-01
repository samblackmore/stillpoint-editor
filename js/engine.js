// Game engine — a port of the Unity turn loop (UnitController +
// GameStateController + World.GetCellsInPath), simplified where noted.
//
// One turn:
//   1. The player taps a cell to build/remove a wall at once (tap to
//      commit), or presses and holds to preview the wall first —
//      release on the grid to build it, release off the grid to cancel
//      (Sam, Nov 29 — the Unity controls update; the old double-tap
//      to preview then commit was tedious and slowed the pace).
//      Every character's path is recomputed against that hypothetical
//      grid and drawn, exactly like Unity's PreviewTurns.
//   2. Enemies adjacent to a player catch it; a player stepping on the
//      Edge is lost (unless reaching the edge is the objective); pickups
//      are collected; objectives are checked.
//   3. Rewind pops a snapshot of the whole state (Unity rewinds
//      incrementally; snapshots are simpler and exact for these grid sizes).
//
// Deliberately simplified in this first version (see README):
//   - No abilities (Freeze, Pull, Bomb warmup). Bombs are approximated:
//     a player ending a turn next to one dies.
//   - No flood spreading when a character has no path; it simply stays put.
//   - No fog: the whole board is visible.
import { T, RULES, ITEM_TYPES, STATIC_ITEM_TYPES, CHARACTER_KINDS } from './types.js?v=81';
import { Nav, ORIENTATION } from './nav.js?v=81';

// Unity turn animation (UnitController + Character.AnimateMove): the
// first character starts at once (MoveDelayInitial 0), each next
// character 0.3s later (MoveDelay, MainGame.unity), each step taking
// 1s (CellMoveSpeed) on an ease-out-expo glide. The logical state still
// advances all at once; these only stage the visual slides.
export const MOVE_MS = 1000;
export const MOVE_STAGGER_MS = 300;
// Snap: easeOutExpo reaches 98% of the way at ~0.56s of the 1s slide,
// so the character is visually at its destination long before the
// slide's full second is up — but the input lock waited for the whole
// slide, so the controls felt dead for ~half a second after the drifter
// had arrived (Sam, Nov 27: "jump the player to destination when
// they're 98% there"). A slide counts as done when easeOutExpo hits
// 0.98: 1 - 2^(-10t) = 0.98 → t ≈ 0.564. The knob is MOVE_SNAP.
export const MOVE_SNAP = 0.98;
export const MOVE_SNAP_MS = Math.ceil(MOVE_MS * (-Math.log2(1 - MOVE_SNAP) / 10)); // ceil: the earliest ms the ease reaches 0.98

const key = (row, col) => `${row},${col}`;

export class Game {
  constructor() {
    this.status = 'playing';
    this.winReason = null;
    this.loseReason = null;
  }

  loadLevel(def) {
    this.def = def;
    this.height = def.grid.length;
    this.width = def.grid[0].length;
    this.orientation = def.orientation ?? ORIENTATION.HORIZONTAL;
    this.terrain = [];
    this.items = new Map(); // "row,col" -> { type, order }
    this.chars = [];
    let id = 0;
    let collectableOrder = 0;
    for (let r = 0; r < this.height; r++) {
      this.terrain.push([]);
      for (let c = 0; c < this.width; c++) {
        const type = def.grid[r][c];
        if (type in CHARACTER_KINDS) {
          this.terrain[r].push(T.EMPTY);
          this.chars.push({
            id: id++,
            kind: CHARACTER_KINDS[type],
            type,
            row: r,
            col: c,
            alive: true,
            finished: false,
            sleeping: false,
            safeAt: 0, // Date.now() the player reached a pin — safe hex scale-in
            caughtAt: 0, // Date.now() the player was caught — caught hex scale-in
            path: [],
            target: null,
            oldPath: null,
          });
        } else if (ITEM_TYPES.has(type) || STATIC_ITEM_TYPES.has(type)) {
          this.terrain[r].push(T.EMPTY);
          // Collectables get an order (row-major) for CollectOrder levels.
          this.items.set(key(r, c), {
            type,
            order: type === T.COLLECTABLE ? collectableOrder++ : 0,
          });
        } else {
          this.terrain[r].push(type);
        }
      }
    }
    this.turn = 0;
    this.wallsBuilt = 0;
    this.collected = { [T.ENDPOINT]: 0, [T.COLLECTABLE]: 0, [T.LURE]: 0, [T.WAYPOINT]: 0 };
    this.collectOrderIndex = 0;
    this.collectOrderFailed = false; // a diamond arrived out of order — the order objective has failed
    this.history = [];
    this.previewState = null;
    // Visual-only animation state (never snapshotted): the staged move
    // plan for the last turn, and hex-item pickup explosions. The
    // renderer reads both; restore() clears them so an undo snaps.
    this.movePlan = []; // [{ch, fromRow, fromCol, delay}] — who slid, from where, starting when
    this.movePlanAt = 0; // Date.now() when the last turn's moves started
    this.pickupFx = []; // [{id, row, col, type, at}] — CollectableBase explosions, at = landing time
    this.pickupSeq = 0;
    this.sparkleFx = []; // [{id, row, col, at}] — diamond pickup sparkles, at = landing time
    this.sparkleSeq = 0;
    // What the last turn did (reset each advanceTurn): the finish flag
    // stops when a player collects a waypoint (endpoint) or reaches a pin.
    this.turnEvents = { endpoint: false, pin: false };
    this.status = 'playing';
    this.winReason = null;
    this.loseReason = null;
    // Sleeping levels: enemies start asleep (Unity: SleepUntilWithinRange).
    const sleepingLevel = !!def.sleeping;
    for (const ch of this.chars) {
      ch.sleeping = sleepingLevel && RULES[ch.kind].sleepRange >= 0 && ch.kind !== 'player';
    }
    this.nav = new Nav(this.height, this.width, this.orientation, (r, c) =>
      this.typesAt(r, c, this.terrain)
    );
    this.recomputePaths();
    return this;
  }

  // All object types on a cell, as Unity's NavInfo sees them.
  typesAt(row, col, terrain = this.terrain) {
    const types = [];
    const t = terrain[row][col];
    if (t !== T.EMPTY) types.push(t);
    const item = this.items.get(key(row, col));
    if (item !== undefined) types.push(item.type);
    for (const ch of this.chars) {
      if (ch.alive && ch.row === row && ch.col === col) types.push(ch.type);
    }
    return types;
  }

  players() {
    return this.chars.filter((c) => c.kind === 'player');
  }

  npcs() {
    return this.chars.filter((c) => c.kind !== 'player');
  }

  // Port of World.GetCellsInPath: when the board has both an Edge and an
  // attractor (Lure/EndPoint), first try to reach an attractor with the
  // Edge blocked; otherwise take the most-attractive path, or the nearest
  // when there is nothing to be attracted to.
  computePathFor(ch, terrain = this.terrain) {
    const rules = RULES[ch.kind];
    if (!rules.searching.length) return { target: null, path: null };
    const nav = terrain === this.terrain ? this.nav : new Nav(this.height, this.width, this.orientation, (r, c) =>
      this.typesAt(r, c, terrain)
    );
    const typesAt = (r, c) => this.typesAt(r, c, terrain);
    const anyEdge = terrain.flat().includes(T.EDGE);
    const anyAttractors = [...this.items.values()].some((it) => it.type === T.LURE || it.type === T.ENDPOINT);
    const oldPath = ch.oldPath;
    if (anyEdge && anyAttractors) {
      const blockingWithEdge = { ...rules.blocking };
      if (!(T.EDGE in blockingWithEdge)) blockingWithEdge[T.EDGE] = -1;
      const res = this.pathWith(nav, typesAt, rules, ch, blockingWithEdge, oldPath, terrain);
      if (res.target) return res;
    }
    return this.pathWith(nav, typesAt, rules, ch, rules.blocking, oldPath, terrain);
  }

  pathWith(nav, typesAt, rules, ch, blocking, oldPath, terrain) {
    // Nav was constructed with this.typesAt bound to this.terrain; for a
    // hypothetical terrain we need a fresh Nav over it.
    const navFor = terrain === this.terrain
      ? nav
      : new Nav(this.height, this.width, this.orientation, typesAt);
    const anyAttractors = [...this.items.values()].some((it) => it.type === T.LURE || it.type === T.ENDPOINT);
    const res = anyAttractors
      ? navFor.pathToMostAttractive(rules.searching, blocking, ch.row, ch.col, rules.searchDistance, oldPath)
      : navFor.pathToNearest(rules.searching, blocking, ch.row, ch.col, rules.searchDistance);
    return res;
  }

  recomputePaths(terrain = this.terrain) {
    for (const ch of this.chars) {
      if (!ch.alive || ch.finished || ch.sleeping) {
        ch.path = [];
        ch.target = null;
        continue;
      }
      const res = this.computePathFor(ch, terrain);
      ch.path = res.path || [];
      ch.target = res.target || null;
    }
  }

  // Wake sleeping enemies whose wake range now contains a player.
  updateSleep() {
    for (const ch of this.chars) {
      if (!ch.sleeping) continue;
      const range = RULES[ch.kind].sleepRange;
      if (range < 0) continue;
      for (const p of this.players()) {
        if (!p.alive) continue;
        const d = this.nav.distance(ch.row, ch.col, p.row, p.col);
        if (d >= 0 && d <= range) {
          ch.sleeping = false;
          break;
        }
      }
    }
  }

  // ---- Preview / commit (tap to commit, hold to preview) ----

  // Tap to commit (Sam, Nov 29 — the Unity controls update): a quick
  // tap builds/removes the wall and advances the turn at once, with no
  // preview step. This is preview + commit in one call — the old
  // double-tap (tap to preview, tap again to commit) was tedious and
  // slowed the pace of the game.
  tapToCommit(row, col) {
    if (this.status !== 'playing') return false;
    const res = this.preview(row, col);
    if (res === null) return false; // not a buildable cell
    if (res === true) return true; // preview() committed it (it was already the previewed cell)
    // res is the fresh previewState — commit it now.
    return this.commit();
  }

  canBuildAt(row, col) {
    const t = this.terrain[row][col];
    if (t !== T.EMPTY && t !== T.SNOW) return false;
    if (this.items.has(key(row, col))) return false;
    if (this.chars.some((c) => c.alive && c.row === row && c.col === col)) return false;
    return true;
  }

  preview(row, col) {
    if (this.status !== 'playing') return null;
    if (this.previewState && this.previewState.row === row && this.previewState.col === col) {
      return this.commit();
    }
    let action = null;
    if (this.terrain[row][col] === T.WALL) action = 'remove';
    else if (this.canBuildAt(row, col)) action = 'build';
    else {
      this.previewState = null;
      this.recomputePaths();
      return null;
    }
    const hypo = this.terrain.map((r) => r.slice());
    hypo[row][col] = action === 'build' ? T.WALL : T.EMPTY;
    const paths = new Map();
    for (const ch of this.chars) {
      if (!ch.alive || ch.finished || ch.sleeping) continue;
      const res = this.computePathFor(ch, hypo);
      paths.set(ch.id, res.path || []);
    }
    this.previewState = { row, col, action, paths, hypo };
    return this.previewState;
  }

  clearPreview() {
    this.previewState = null;
    this.recomputePaths();
  }

  snapshot() {
    return JSON.parse(JSON.stringify({
      terrain: this.terrain,
      items: [...this.items.entries()],
      chars: this.chars.map((c) => ({
        row: c.row, col: c.col, alive: c.alive, finished: c.finished, sleeping: c.sleeping,
        safeAt: c.safeAt, caughtAt: c.caughtAt,
      })),
      turn: this.turn,
      wallsBuilt: this.wallsBuilt,
      collected: this.collected,
      collectOrderIndex: this.collectOrderIndex,
      collectOrderFailed: this.collectOrderFailed,
    }));
  }

  restore(snap) {
    // Deep-copy: the snapshot must survive being restored from repeatedly
    // (a solver replays the same snapshot many times), so never alias its
    // arrays — a commit mutates this.terrain in place.
    this.terrain = snap.terrain.map((row) => row.slice());
    this.items = new Map(snap.items.map(([k, v]) => [k, { ...v }]));
    snap.chars.forEach((s, i) => Object.assign(this.chars[i], s));
    this.turn = snap.turn;
    this.wallsBuilt = snap.wallsBuilt;
    this.collected = snap.collected;
    this.collectOrderIndex = snap.collectOrderIndex;
    this.collectOrderFailed = snap.collectOrderFailed;
    this.status = 'playing';
    this.winReason = null;
    this.loseReason = null;
    this.previewState = null;
    // Visual state is transient: an undo snaps characters to the
    // restored cells with no ghost slides or explosions.
    this.movePlan = [];
    this.pickupFx = [];
    this.sparkleFx = [];
    this.turnEvents = { endpoint: false, pin: false };
    this.recomputePaths();
  }

  // True while any character's step slide is still running (Unity blocks
  // input during the multi-turn move animation). A slide counts as done
  // at the snap (MOVE_SNAP), not at the full 1s — the last 2% of the
  // ease is imperceptible, so input comes back as soon as the
  // characters have visually arrived. Explosions run longer but don't
  // block input — they're cosmetic.
  movesAnimating(now = Date.now()) {
    if (!this.movePlan.length) return false;
    const lastDelay = Math.max(...this.movePlan.map((m) => m.delay));
    return now < this.movePlanAt + lastDelay + MOVE_SNAP_MS;
  }

  commit() {
    if (this.status !== 'playing') return false;
    if (!this.previewState) return false;
    this.history.push(this.snapshot());
    const { row, col, action, paths } = this.previewState;
    this.terrain[row][col] = action === 'build' ? T.WALL : T.EMPTY;
    if (action === 'build') this.wallsBuilt++;
    // Advance along the paths previewed against the hypothetical grid
    // (Unity commits the previewed paths, not freshly computed ones).
    for (const ch of this.chars) {
      const p = paths.get(ch.id);
      if (p) {
        ch.oldPath = ch.path;
        ch.path = p;
      }
    }
    this.previewState = null;
    this.turn++;
    this.advanceTurn();
    return true;
  }

  // One turn with no wall change (the step-forward button).
  // `force` is for the finish flag: Unity's flag calls CommitTurn
  // directly, so it works even on levels where the step-forward button
  // is disabled (tut_0_0) — the flag must not spin 100 turns doing
  // nothing there.
  stepForward({ animate = true, force = false } = {}) {
    if (this.status !== 'playing') return false;
    if (this.def.disableStepForward && !force) return false;
    this.history.push(this.snapshot());
    this.turn++;
    this.advanceTurn({ animate });
    return true;
  }

  rewind() {
    const snap = this.history.pop();
    if (!snap) return false;
    this.restore(snap);
    return true;
  }

  advanceTurn({ animate = true } = {}) {
    this.updateSleep();
    // What this turn did, for the finish flag's stop conditions.
    this.turnEvents = { endpoint: false, pin: false };
    // Players first, then NPCs (Unity advances _allCharacters in load order;
    // players are listed first in the level grids we ship).
    const movers = [...this.players(), ...this.npcs()];
    // Visual move plan (Unity: MoveDelayInitial 0, +MoveDelay 0.3s per
    // character that can move). The logical state still advances at
    // once; the renderer slides each character from its old cell on
    // this plan, so you see them move in turn. With animate: false
    // (the finish flag) there is no plan at all — characters jump to
    // their next cell instantly and movesAnimating() stays false.
    this.movePlan = [];
    this.movePlanAt = Date.now();
    const slideMs = animate ? MOVE_SNAP_MS : 0;
    let delay = 0;
    for (const mover of movers) {
      if (!mover.alive || mover.finished || mover.sleeping) continue;
      if (!mover.path || mover.path.length === 0) continue; // no path: stays put
      const next = mover.path[0];
      // Blocked if another living character currently sits on the next cell.
      if (this.chars.some((c) => c !== mover && c.alive && c.row === next.row && c.col === next.col)) {
        continue;
      }
      if (this.terrain[next.row][next.col] === T.WALL) {
        // Digger behaviour: destroy the wall and move into the cell.
        if (!RULES[mover.kind].canMoveAfterDestroyWall) continue;
        this.terrain[next.row][next.col] = T.EMPTY;
      }
      const fromRow = mover.row;
      const fromCol = mover.col;
      mover.oldPath = mover.path;
      mover.row = next.row;
      mover.col = next.col;
      mover.path = mover.path.slice(1);
      this.onArrive(mover, animate ? delay : 0, slideMs);
      if (animate) {
        this.movePlan.push({ ch: mover, fromRow, fromCol, delay });
        delay += MOVE_STAGGER_MS;
      }
    }

    // Enemies (and bombs, approximated) catch adjacent players. A catch
    // lands when the turn's moves land (the last slide's snap), so the
    // red hex pops in then, not at the turn's start.
    const turnEndAt = this.movePlanAt + (this.movePlan.length ? Math.max(...this.movePlan.map((m) => m.delay)) : 0) + slideMs;
    for (const p of this.players()) {
      if (!p.alive || p.finished) continue;
      const dangerCells = this.adjacentOpenCells(p.row, p.col);
      for (const ch of this.chars) {
        if (!ch.alive || ch.kind === 'player') continue;
        if (ch.kind === 'enemy' || ch.kind === 'bomb') {
          if (dangerCells.some(([r, c]) => ch.row === r && ch.col === c)) {
            p.alive = false;
            p.killedBy = ch.kind;
            p.caughtAt = turnEndAt;
          }
        }
      }
    }

    // Re-path before judging the end: a player that just collected its
    // target may have a new one, and only a genuinely pathless player ends it.
    this.recomputePaths();
    this.updateEnemyPins();
    this.checkEnd();
  }

  // Survival: once the required turn count is reached, the enemy pins
  // along the bottom turn into safe pins (Unity: ObjectivesBox flips
  // them when turnsRemaining hits 0, via NoLongerEnemyPin + BecomePin).
  // Runs after the turn's moves resolve, so a drifter that steps on one
  // on the very turn the timer completes is still caught — the safe
  // pins are usable from the next turn on. The terrain is snapshotted,
  // so undo restores the enemy pins.
  updateEnemyPins() {
    const survival = this.def.objectives?.SurvivalTurnCount || 0;
    if (survival <= 0 || this.turn < survival) return;
    for (let r = 0; r < this.terrain.length; r++) {
      for (let c = 0; c < this.terrain[r].length; c++) {
        if (this.terrain[r][c] === T.ENEMY_PIN) this.terrain[r][c] = T.PIN;
      }
    }
  }

  // The player's own cell plus adjacent cells reachable without crossing a
  // wall — the same flood Unity uses for the catch check (distance 0: the
  // flood still includes the immediate neighbours, see Navigation.Search).
  adjacentOpenCells(row, col) {
    const cells = [[row, col]];
    const flooded = this.nav.flood([T.EMPTY], { [T.WALL]: -1 }, row, col, 0);
    for (const f of flooded) {
      if (f.row !== row || f.col !== col) cells.push([f.row, f.col]);
    }
    return cells;
  }

  // Landing on a cell. Any character can pick up an item (Unity:
  // Character.Advance calls TryPickUpItem for whatever is on the cell) —
  // the port used to do this for players only, so an enemy landing on a
  // lure left it sitting there. `delay` is the character's move delay in
  // this turn's plan; the explosion (if any) starts when its slide lands
  // (`slideMs` is 0 on a no-animation turn, so it starts at once).
  onArrive(mover, delay = 0, slideMs = MOVE_SNAP_MS) {
    const k = key(mover.row, mover.col);
    const item = this.items.get(k);
    if (item !== undefined && ITEM_TYPES.has(item.type)) {
      this.items.delete(k);
      // Unity counts a "collect" by items disappearing off the board,
      // whoever picked them up (ObjectivesBox: OriginalItemCount -
      // Count) — so the counter rises for enemies too, not just the player,
      // whether or not the diamond was the next one in the order.
      this.collected[item.type]++;
      // The order objective tracks the sequence separately (below).
      this.trackCollectOrder(item);
      // A player collecting a waypoint (endpoint) stops the finish flag
      // (Unity: CommitTurnsUntilWinOrLose breaks on EndPoint pickup).
      if (item.type === T.ENDPOINT && mover.kind === 'player') {
        this.turnEvents.endpoint = true;
      }
      // Lure.PickedUpBy kills only Players; an enemy just eats it.
      if (item.type === T.LURE && mover.kind === 'player') {
        mover.alive = false;
        mover.killedBy = 'lure';
        mover.caughtAt = this.movePlanAt + delay + slideMs;
      }
      // Endpoint + lure are CollectableBase in Unity: their 6 hex
      // segments explode apart on pickup. The renderer starts the
      // explosion when this character's slide lands on the cell.
      if (item.type === T.ENDPOINT || item.type === T.LURE) {
        this.pickupFx.push({
          id: this.pickupSeq++,
          row: mover.row,
          col: mover.col,
          type: item.type,
          at: this.movePlanAt + delay + slideMs,
        });
      }
      // A diamond is an Item in Unity, so it just vanishes — but it
      // spawns its Sparkle prefab on pickup. The sparkle appears when
      // this character's slide STARTS (movePlanAt + its stagger
      // delay), not when it lands — in Unity the feedback is
      // immediate, and waiting for the full slide to finish reads as
      // a delay (Sam, Dec 1). The order number rides along so the
      // renderer can keep the diamond (and its number) drawn until
      // then — the item is deleted from the board at once, so without
      // this the diamond would vanish the moment the turn is
      // committed, before the character even starts moving.
      if (item.type === T.COLLECTABLE) {
        this.sparkleFx.push({
          id: this.sparkleSeq++,
          row: mover.row,
          col: mover.col,
          order: item.order ?? null,
          at: this.movePlanAt + delay,
        });
      }
    }
    if (mover.kind === 'player') {
      const terrain = this.terrain[mover.row][mover.col];
      if (RULES.player.stopOn.includes(terrain)) {
        mover.finished = true;
        // Reaching a pin stops the finish flag too (Sam's call — Unity's
        // loop only breaks on endpoint pickup and game end, but the flag
        // is meant to run "until reach waypoint or pins").
        if (terrain === T.PIN) {
          this.turnEvents.pin = true;
          mover.safeAt = this.movePlanAt + delay + slideMs;
        }
      }
      if (terrain === T.EDGE) {
        // Unity: a player that steps on the Edge is lost in the void.
        mover.alive = false;
        mover.killedBy = 'edge';
        mover.caughtAt = this.movePlanAt + delay + slideMs;
      }
      if (terrain === T.ENEMY_PIN) {
        // Unity: a player finishing on an enemy pin is Caught (a red
        // hex, not a safe one). The port kills them outright, like the
        // edge — a caught drifter can't survive the turn count or reach
        // a safe pin, so the level is lost.
        mover.alive = false;
        mover.killedBy = 'enemypin';
        mover.caughtAt = this.movePlanAt + delay + slideMs;
        this.turnEvents.pin = true;
      }
    }
  }

  // Advance the collect-order sequence for a diamond pickup, or break
  // it. `collectOrderIndex` is how many diamonds have been collected in
  // the correct order so far (a prefix of the sequence); once a diamond
  // arrives out of order the objective has failed (Unity: IsFailed, and
  // its number markers hide) and the index stops advancing. The count
  // above is separate — Unity counts a collect by removal, so an
  // out-of-order diamond still counts toward "collect at least N".
  trackCollectOrder(item) {
    const order = this.def.objectives?.CollectOrder;
    if (!order || order.length === 0) return;
    if (item.type !== T.COLLECTABLE) return;
    if (this.collectOrderFailed) return;
    if (this.collectOrderIndex >= order.length) return; // sequence complete
    const expected = order[this.collectOrderIndex];
    if (item.order === expected) {
      this.collectOrderIndex++;
    } else {
      this.collectOrderFailed = true;
    }
  }

  // The 1-based number shown over a diamond in a CollectOrder level
  // (its position in the pickup sequence), or null when the level has
  // no order objective. The port's CollectOrder is the sequence of
  // diamond row-major indices in pickup order, so the number is the
  // diamond's index into that sequence.
  collectOrderNumber(itemOrder) {
    const order = this.def.objectives?.CollectOrder;
    if (!order || order.length === 0) return null;
    const i = order.indexOf(itemOrder);
    return i < 0 ? null : i + 1;
  }

  // ---- Objectives / win / lose ----

  // Objective evaluation, ported from ObjectivesBox.Refresh().
  //
  // ReachEdge is *not* about Edge cells: in Unity it completes when every
  // player is standing on a Pin, and fails when every player has stopped
  // (finished or pathless) without all being pinned. Edge terrain is a
  // hazard — a player stepping on it dies.
  objectiveList() {
    const o = this.def.objectives || {};
    const list = [];
    const players = this.players();
    const pinned = players.filter(
      (p) => p.alive && this.terrain[p.row][p.col] === T.PIN
    ).length;
    const stopped = players.filter(
      (p) => p.finished || !p.alive || p.path.length === 0
    ).length;
    if (o.ReachEdge) {
      const failed = players.some((p) => !p.alive) || (stopped === players.length && pinned !== players.length);
      list.push({
        id: 'edge', label: 'Reach the safe zone',
        done: players.length > 0 && pinned === players.length,
        failed,
        progress: `${pinned}/${players.length} safe`,
      });
    }
    if (o.ReachOldTimer) {
      const onTimer = players.some((p) => {
        const item = this.items.get(key(p.row, p.col));
        return p.alive && item?.type === T.OLDTIMER;
      });
      list.push({
        id: 'oldtimer', label: 'Reach the Old Timer',
        done: onTimer,
      });
    }
    if (o.SurvivalTurnCount > 0) {
      list.push({
        id: 'survive', label: `Survive ${o.SurvivalTurnCount} turns`,
        done: this.turn >= o.SurvivalTurnCount && players.every((p) => p.alive),
        progress: `${Math.min(this.turn, o.SurvivalTurnCount)}/${o.SurvivalTurnCount}`,
      });
    }
    if (o.SurvivalTurnCountBonus > 0) {
      list.push({
        id: 'survive-bonus', label: `Bonus: survive ${o.SurvivalTurnCountBonus} turns`,
        done: this.turn >= o.SurvivalTurnCountBonus && players.every((p) => p.alive),
        optional: true,
        progress: `${Math.min(this.turn, o.SurvivalTurnCountBonus)}/${o.SurvivalTurnCountBonus}`,
      });
    }
    // Unity only creates an objective for CollectAtLeast > 0.
    for (const c of o.CollectItemObjectives || []) {
      if (!(c.CollectAtLeast > 0)) continue;
      const have = this.collected[c.ItemType] || 0;
      const need = c.CollectAtLeast;
      const max = c.CollectNoMoreThan || 0;
      list.push({
        id: `collect-${c.ItemType}`,
        label: `Collect ${need > 0 ? `at least ${need} ` : ''}${nameOf(c.ItemType)}${max > 0 ? ` (no more than ${max})` : ''}`,
        done: have >= need,
        failed: max > 0 && have > max,
        optional: !!c.IsOptional,
        progress: `${have}/${need}`,
      });
    }
    if (o.BuildWallsNoMoreThan > 0) {
      // Unity: complete at exactly N walls, failed past N.
      list.push({
        id: 'walls', label: `Build exactly ${o.BuildWallsNoMoreThan} walls`,
        done: this.wallsBuilt === o.BuildWallsNoMoreThan,
        failed: this.wallsBuilt > o.BuildWallsNoMoreThan,
        progress: `${this.wallsBuilt}/${o.BuildWallsNoMoreThan}`,
      });
    }
    if (o.TrapObjectives?.some((t) => t > 0)) {
      list.push({
        id: 'trap', label: 'Trap objective (not ported yet)',
        done: false, unsupported: true,
      });
    }
    if (o.CollectOrder && o.CollectOrder.length > 0) {
      // Unity's literal text, and IsOptional in Unity: it doesn't block
      // the win, but collecting out of order fails it (and hides the
      // number markers over the diamonds).
      const total = o.CollectOrder.length;
      list.push({
        id: 'collect-order', label: 'collect in order',
        done: !this.collectOrderFailed && this.collectOrderIndex >= total,
        failed: this.collectOrderFailed,
        optional: true,
        progress: `${this.collectOrderIndex}/${total}`,
      });
    }
    return list;
  }

  requiredObjectives() {
    return this.objectiveList().filter((o) => !o.optional && !o.unsupported);
  }

  allObjectivesComplete() {
    return this.requiredObjectives().every((o) => o.done);
  }

  anyObjectiveFailed() {
    // Only a failed REQUIRED objective ends the level (Unity: a failed
    // optional objective just sits failed in the box — the "collect in
    // order" objective is optional, so breaking the order marks it
    // failed and hides its markers but doesn't lose the level on its own).
    return this.requiredObjectives().some((o) => o.failed);
  }

  checkEnd() {
    const playersGone = this.players().every(
      (p) => p.finished || !p.alive || p.path.length === 0
    );
    if (this.allObjectivesComplete()) {
      this.status = 'won';
      this.winReason = 'All objectives complete';
      return;
    }
    if (this.anyObjectiveFailed() || playersGone) {
      this.status = 'lost';
      const dead = this.players().find((p) => !p.alive);
      this.loseReason = dead
        ? dead.killedBy === 'edge'
          ? 'The Drifter wandered off the edge'
          : dead.killedBy === 'bomb'
            ? 'The Drifter was caught by a bomb'
            : dead.killedBy === 'lure'
              ? 'The Drifter fell for the lure'
              : dead.killedBy === 'enemypin'
                ? 'The Drifter was caught on an enemy pin'
                : 'The Drifter was caught'
        : 'The Drifter has nowhere left to go';
    }
  }
}

function nameOf(type) {
  return { [T.ENDPOINT]: 'endpoints', [T.COLLECTABLE]: 'diamonds', [T.LURE]: 'lures' }[type] || 'items';
}
