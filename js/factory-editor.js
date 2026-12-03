// Shared factory editor — one form for every field of a factory,
// used by both the menu (index.html) and the Factories page
// (factories.html). Sam, Nov 28: factories should be editable in
// the browser instead of going back and forth over chat, with a
// plus button to add one and a pencil on each card to edit it, and
// every possible field editable. The UX is deliberately plain
// prototyping: number inputs (with their native spinners) for
// counts and ranges, checkboxes for on/off, a select for wall
// density, and radio buttons for the pin edges.
//
// A factory doc is { id, name, chapter, theme, color, sourceLevels,
// generatable, settings }. The settings are exactly the generator
// config shape (see generator.js DEFAULT_CONFIG). fill/read work on
// the whole doc so the name, colour and theme are editable too, not
// just the numbers.
import { DEFAULT_CONFIG } from './generator.js?v=82';

const $ = (id) => document.getElementById(id);

// ---- Pin edges (radio buttons) ----
// One side (4 options), two opposite sides (2 options), or all
// sides — plus Random, which rolls one of the seven per level.
export const PIN_EDGE_OPTIONS = [
  { value: 'random', label: 'Random — roll one per level', group: 'Random' },
  { value: 'random-single', label: 'Random single side', group: 'Random' },
  { value: 'bottom', label: 'Bottom', group: 'One side' },
  { value: 'top', label: 'Top', group: 'One side' },
  { value: 'left', label: 'Left', group: 'One side' },
  { value: 'right', label: 'Right', group: 'One side' },
  { value: 'left+right', label: 'Left + right', group: 'Two sides' },
  { value: 'top+bottom', label: 'Top + bottom', group: 'Two sides' },
  { value: 'all', label: 'All four sides', group: 'All sides' },
];

// ---- Form fields ----
// Each row is [label, html]. Number inputs carry their bounds so
// the browser clamps them; readFactoryForm clamps again and keeps
// min <= max. Items (endpoints/lures/diamonds) are min–max with a
// "must collect at least" (≥) and a "collect no more than" (≤,
// 0 = no limit).
function rangeRow(label, minId, maxId, min, max) {
  return `<div class="field"><label>${label}</label><span class="range"><input type="number" id="${minId}" min="${min}" max="${max}"> – <input type="number" id="${maxId}" min="${min}" max="${max}"></span></div>`;
}
function itemsRow(label, minId, maxId, mustId, atMostId, min, max, extra = '') {
  return `<div class="field"><label>${label}</label><span class="range"><input type="number" id="${minId}" min="${min}" max="${max}"> – <input type="number" id="${maxId}" min="${min}" max="${max}"> ≥ <input type="number" id="${mustId}" min="0" max="${max}" title="Must collect at least this many"> ≤ <input type="number" id="${atMostId}" min="0" max="9" title="Collect no more than this many (0 = no limit)">${extra}</span></div>`;
}

// ---- Spawn position (radio buttons) ----
// Where the player characters start. 'random' is the current
// behaviour (the middle third of the board); 'away' spawns them on
// the opposite side from the pins, within 20% of that edge.
export const SPAWN_POSITION_OPTIONS = [
  { value: 'random', label: 'Random' },
  { value: 'away', label: 'Away from edge' },
];

function spawnPositionRow() {
  const radios = SPAWN_POSITION_OPTIONS.map((opt) =>
    `<label><input type="radio" name="fSpawnPosition" value="${opt.value}"> ${opt.label}</label>`).join('');
  return `<div class="field"><label>Spawn position</label><span class="range">${radios}</span></div>`;
}

function pinEdgesRow() {
  const groups = [];
  let current = null;
  for (const opt of PIN_EDGE_OPTIONS) {
    if (opt.group !== current) {
      if (current !== null) groups.push('</span>');
      groups.push(`<span class="radio-group-label">${opt.group}</span><span class="range">`);
      current = opt.group;
    }
    groups.push(`<label><input type="radio" name="fPinEdges" value="${opt.value}"> ${opt.label}</label>`);
  }
  groups.push('</span>');
  return `<div class="field"><label>Pin edges</label>${groups.join('')}</div>`;
}

export function factoryFormHtml() {
  return `
  <h4>Factory</h4>
  <div class="field"><label>Name</label><input type="text" id="fName" size="28"></div>
  <div class="field"><label>Colour</label><input type="color" id="fColor"></div>
  <div class="field"><label>Theme</label><input type="text" id="fTheme" size="28"></div>
  <div class="field"><label>Chapter</label><input type="text" id="fChapter" size="28"></div>
  <div class="field"><label><input type="checkbox" id="fGeneratable"> Generatable</label></div>
  <h4>Board</h4>
  <p class="form-hint">Each pair is min – max: the generator rolls a random number in that range for every level.</p>
  ${rangeRow('Width', 'fWidthMin', 'fWidthMax', 3, 21)}
  ${rangeRow('Height', 'fHeightMin', 'fHeightMax', 3, 16)}
  ${rangeRow('Wall seeds', 'fSeedsMin', 'fSeedsMax', 0, 9)}
  <div class="field"><label>Wall density</label><select id="fDensity"><option>VerySparse</option><option>Sparse</option><option>Normal</option><option>Dense</option></select></div>
  <div class="field"><label>Edge border</label><span class="range"><label><input type="checkbox" id="fEdgeTop"> top</label><label><input type="checkbox" id="fEdgeBottom"> bottom</label><label><input type="checkbox" id="fEdgeLeft"> left</label><label><input type="checkbox" id="fEdgeRight"> right</label></span></div>
  <h4>Characters</h4>
  <div class="field"><label>Players</label><input type="number" id="fPlayers" min="1" max="2"></div>
  ${spawnPositionRow()}
  ${rangeRow('Enemies', 'fEnemyMin', 'fEnemyMax', 0, 4)}
  ${rangeRow('Bomb enemies', 'fBombMin', 'fBombMax', 0, 4)}
  ${rangeRow('Bomb enemies (6)', 'fBomb6Min', 'fBomb6Max', 0, 4)}
  ${rangeRow('Bomb enemies (9)', 'fBomb9Min', 'fBomb9Max', 0, 4)}
  ${rangeRow('Pull enemies', 'fPullMin', 'fPullMax', 0, 4)}
  ${rangeRow('Diggers', 'fDiggerMin', 'fDiggerMax', 0, 4)}
  ${rangeRow('Flood', 'fFloodMin', 'fFloodMax', 0, 4)}
  <h4>Items</h4>
  <p class="form-hint">≥ is how many you must collect, ≤ is the most that counts (0 = no limit). When "Must collect all" is on, you must collect every diamond in the level and the ≥ is ignored.</p>
  ${itemsRow('Endpoints', 'fEndMin', 'fEndMax', 'fEndMust', 'fEndAtMost', 0, 4)}
  ${itemsRow('Lures', 'fLureMin', 'fLureMax', 'fLureMust', 'fLureAtMost', 0, 7)}
  ${itemsRow('Diamonds', 'fDiamMin', 'fDiamMax', 'fDiamMust', 'fDiamAtMost', 0, 5, ' <label title="You must collect every diamond in the level"><input type="checkbox" id="fDiamMustAll"> Must collect all</label>')}
  ${rangeRow('Snow', 'fSnowMin', 'fSnowMax', 0, 4)}
  <h4>Objectives</h4>
  ${rangeRow('Survival turns', 'fSurvMin', 'fSurvMax', 0, 30)}
  <div class="field"><label><input type="checkbox" id="fOrder"> Collect in order</label></div>
  ${pinEdgesRow()}`;
}

// Build the form into `host` (a DOM element). Call once per page;
// the element IDs are shared, so only one editor may be visible
// at a time on a page.
export function buildFactoryForm(host) {
  host.innerHTML = factoryFormHtml();
  // Toggling "Must collect all" greys the ≥ out live — it's ignored
  // while the box is checked, so it shouldn't look editable.
  $('fDiamMustAll').addEventListener('change', () => {
    $('fDiamMust').disabled = $('fDiamMustAll').checked;
  });
}

// Fill the form from a factory doc. `doc.settings` is merged over
// DEFAULT_CONFIG so a doc missing a field still shows a value.
export function fillFactoryForm(doc) {
  const s = { ...DEFAULT_CONFIG, ...(doc.settings || {}) };
  const set = (id, v) => { $(id).value = v; };
  const setRange = (minId, maxId, r) => { set(minId, r.min); set(maxId, r.max); };
  set('fName', doc.name || '');
  $('fColor').value = doc.color || '#5F869F';
  set('fTheme', doc.theme || '');
  set('fChapter', doc.chapter || '');
  $('fGeneratable').checked = doc.generatable !== false;
  setRange('fWidthMin', 'fWidthMax', s.width);
  setRange('fHeightMin', 'fHeightMax', s.height);
  setRange('fSeedsMin', 'fSeedsMax', s.wallSeedCount);
  $('fDensity').value = s.wallDensity;
  set('fPlayers', s.playerCount);
  setRange('fEnemyMin', 'fEnemyMax', s.enemyCount);
  setRange('fBombMin', 'fBombMax', s.bombEnemyCount);
  setRange('fBomb6Min', 'fBomb6Max', s.bombEnemy6Count);
  setRange('fBomb9Min', 'fBomb9Max', s.bombEnemy9Count);
  setRange('fPullMin', 'fPullMax', s.pullEnemyCount);
  setRange('fDiggerMin', 'fDiggerMax', s.diggerCount);
  setRange('fFloodMin', 'fFloodMax', s.floodCount);
  const setItems = (minId, maxId, mustId, atMostId, it) => {
    setRange(minId, maxId, it);
    set(mustId, it.mustCollectAtLeast || 0);
    set(atMostId, it.canCollectNoMoreThan || 0);
  };
  setItems('fEndMin', 'fEndMax', 'fEndMust', 'fEndAtMost', s.endPoints);
  setItems('fLureMin', 'fLureMax', 'fLureMust', 'fLureAtMost', s.lures);
  setItems('fDiamMin', 'fDiamMax', 'fDiamMust', 'fDiamAtMost', s.collectables);
  // "Must collect all" defaults to on — a factory saved before this
  // field existed has no value, so missing means true. When it's on
  // the ≥ is ignored, so the input is disabled to say so.
  $('fDiamMustAll').checked = s.collectables.mustCollectAll !== false;
  $('fDiamMust').disabled = $('fDiamMustAll').checked;
  setRange('fSnowMin', 'fSnowMax', s.snow);
  setRange('fSurvMin', 'fSurvMax', s.survivalTurnCount);
  $('fOrder').checked = !!s.orderObjective;
  $('fEdgeTop').checked = !!s.edgeTop;
  $('fEdgeBottom').checked = !!s.edgeBottom;
  $('fEdgeLeft').checked = !!s.edgeLeft;
  $('fEdgeRight').checked = !!s.edgeRight;
  const pin = s.pinEdges || 'bottom';
  const radio = document.querySelector(`input[name="fPinEdges"][value="${pin}"]`)
    || document.querySelector('input[name="fPinEdges"][value="bottom"]');
  if (radio) radio.checked = true;
  const spawn = s.spawnPosition || 'random';
  const spawnRadio = document.querySelector(`input[name="fSpawnPosition"][value="${spawn}"]`)
    || document.querySelector('input[name="fSpawnPosition"][value="random"]');
  if (spawnRadio) spawnRadio.checked = true;
}

// Read the form back into a factory doc, merged over `base` (a
// factory doc). Unknown settings on the base survive; every field
// the form shows is overwritten from it.
export function readFactoryForm(base) {
  const num = (id, fallback) => {
    const v = parseInt($(id).value, 10);
    return Number.isFinite(v) ? v : fallback;
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const range = (minId, maxId, r, lo, hi) => {
    const min = clamp(num(minId, r.min), lo, hi);
    const max = clamp(num(maxId, r.max), lo, hi);
    return { min: Math.min(min, max), max: Math.max(min, max) };
  };
  const items = (minId, maxId, mustId, atMostId, it, lo, hi) => ({
    ...range(minId, maxId, it, lo, hi),
    mustCollectAtLeast: clamp(num(mustId, it.mustCollectAtLeast || 0), 0, hi),
    canCollectNoMoreThan: clamp(num(atMostId, it.canCollectNoMoreThan || 0), 0, 9),
  });
  const s = { ...DEFAULT_CONFIG, ...(base.settings || {}) };
  // (defaults, with the base's settings over them, so a field the
  // form doesn't show would keep the shipped value; the form then
  // overwrites every field it shows)
  s.width = range('fWidthMin', 'fWidthMax', s.width, 3, 21);
  s.height = range('fHeightMin', 'fHeightMax', s.height, 3, 16);
  s.wallSeedCount = range('fSeedsMin', 'fSeedsMax', s.wallSeedCount, 0, 9);
  s.wallDensity = $('fDensity').value;
  s.playerCount = clamp(num('fPlayers', s.playerCount), 1, 2);
  s.enemyCount = range('fEnemyMin', 'fEnemyMax', s.enemyCount, 0, 4);
  s.bombEnemyCount = range('fBombMin', 'fBombMax', s.bombEnemyCount, 0, 4);
  s.bombEnemy6Count = range('fBomb6Min', 'fBomb6Max', s.bombEnemy6Count, 0, 4);
  s.bombEnemy9Count = range('fBomb9Min', 'fBomb9Max', s.bombEnemy9Count, 0, 4);
  s.pullEnemyCount = range('fPullMin', 'fPullMax', s.pullEnemyCount, 0, 4);
  s.diggerCount = range('fDiggerMin', 'fDiggerMax', s.diggerCount, 0, 4);
  s.floodCount = range('fFloodMin', 'fFloodMax', s.floodCount, 0, 4);
  s.endPoints = items('fEndMin', 'fEndMax', 'fEndMust', 'fEndAtMost', s.endPoints, 0, 4);
  s.lures = items('fLureMin', 'fLureMax', 'fLureMust', 'fLureAtMost', s.lures, 0, 7);
  s.collectables = items('fDiamMin', 'fDiamMax', 'fDiamMust', 'fDiamAtMost', s.collectables, 0, 5);
  s.collectables.mustCollectAll = $('fDiamMustAll').checked;
  s.snow = range('fSnowMin', 'fSnowMax', s.snow, 0, 4);
  s.survivalTurnCount = range('fSurvMin', 'fSurvMax', s.survivalTurnCount, 0, 30);
  s.orderObjective = $('fOrder').checked;
  s.edgeTop = $('fEdgeTop').checked;
  s.edgeBottom = $('fEdgeBottom').checked;
  s.edgeLeft = $('fEdgeLeft').checked;
  s.edgeRight = $('fEdgeRight').checked;
  const pin = document.querySelector('input[name="fPinEdges"]:checked');
  s.pinEdges = pin ? pin.value : 'bottom';
  const spawn = document.querySelector('input[name="fSpawnPosition"]:checked');
  s.spawnPosition = spawn ? spawn.value : 'random';
  return {
    ...base,
    name: $('fName').value.trim() || base.name || 'Untitled factory',
    color: $('fColor').value || base.color || '#5F869F',
    theme: $('fTheme').value,
    chapter: $('fChapter').value,
    generatable: $('fGeneratable').checked,
    settings: s,
  };
}

// Apply a saved override to a shipped factory doc. Overrides used
// to be settings-only; since the editor now covers the name, colour
// and theme too, a new override is a full factory doc. Both shapes
// read back: a doc-shaped override (it has `settings`) replaces the
// metadata and the settings, a settings-shaped one only the settings.
export function applyFactoryOverride(doc, override) {
  if (!override) return doc;
  if (override.settings) return { ...doc, ...override };
  return { ...doc, settings: override };
}

// A blank factory doc for the "+" button: the shipped defaults,
// a fresh id, and a name the user can change in the form.
export function newFactoryDoc() {
  return {
    id: `custom-new-${Date.now().toString(36)}`,
    name: 'New factory',
    chapter: '',
    theme: '',
    color: '#5F869F',
    sourceLevels: [],
    generatable: true,
    settings: { ...DEFAULT_CONFIG },
  };
}
