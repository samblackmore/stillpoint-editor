// Factories page — a card per generator factory, with icon chips for
// what it contains. Tapping a factory opens its own page
// (factory.html), where every field is editable and the play buttons
// live — no pencil, no scrolling to an editor panel (Sam, Nov 30).
// Data comes from factories/index.json + one JSON per factory; saved
// edits and custom factories come from the same localStorage keys the
// menu's factory editor uses.
import { applyFactoryOverride, newFactoryDoc } from './factory-editor.js?v=76';
import { sizeWord } from './factory-size.js?v=76';
import { darken, lighten } from './factory-color.js?v=76';

const FACTORY_OVERRIDE_KEY = 'stillpoint-factory-overrides';
const CUSTOM_FACTORY_KEY = 'stillpoint-custom-factories';

const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>\"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function readStore(key) {
  try { return JSON.parse(localStorage.getItem(key) || '{}'); }
  catch { return {}; }
}

function writeStore(key, obj) {
  try { localStorage.setItem(key, JSON.stringify(obj)); } catch { /* private mode */ }
}

// (The header is always player yellow now — the white/yellow
// toggle was removed, Sam Nov 28.)

// ---- Icons (inline SVG, 14px) ----
const svg = (inner, fill) =>
  `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" ${fill ? `fill="${fill}"` : ''}>${inner}</svg>`;
const ICONS = {
  circle: (color) => svg(`<circle cx="8" cy="8" r="6"/>`, color),
  diamond: () => svg(`<path d="M8 1.5 14.5 8 8 14.5 1.5 8Z"/>`, '#44d6a0'),
  hexRing: (color) =>
    `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><polygon points="8,1.2 14,4.6 14,11.4 8,14.8 2,11.4 2,4.6" fill="none" stroke="${color}" stroke-width="2"/></svg>`,
  grid: () => svg(`<rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1"/><rect x="9" y="1.5" width="5.5" height="5.5" rx="1"/><rect x="1.5" y="9" width="5.5" height="5.5" rx="1"/><rect x="9" y="9" width="5.5" height="5.5" rx="1"/>`, 'currentColor'),
  wall: () => svg(`<polygon points="8,1.2 14,4.6 14,11.4 8,14.8 2,11.4 2,4.6"/>`, 'currentColor'),
  clock: () =>
    `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 4.8V8l2.4 1.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  order: () =>
    `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  edge: () =>
    `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="1" fill="none" stroke="currentColor" stroke-width="2"/></svg>`,
};


// The card title drops the "Stage N — " prefix ("Stage 6 — Friends"
// reads as just "Friends"); names without it ("Survival 1") stay
// as-is (Sam, Nov 30).
function shortName(name) {
  const parts = String(name).split('—');
  return (parts.length > 1 ? parts[parts.length - 1] : name).trim();
}

function featuresFor(s) {
  const features = [];
  // A thing is shown by name only (Sam, Nov 30 — he doesn't care how
  // many of a thing a factory has). If its range starts at 0 it may or
  // may not spawn in a given level, so it gets a "(?)" — otherwise
  // it's guaranteed and gets just the name. A thing with max 0 isn't
  // shown at all. The grid size and player count aren't things, so
  // they aren't listed either — they're on the factory page.
  //
  // The two columns are split by kind (Sam, Nov 30): the LEFT column
  // holds in-game types — the things that spawn on the board (enemies,
  // waypoints, lures, diamonds, walls) — and the RIGHT column holds
  // level-related things — the size word, the survival objective, the
  // ordered rule, the edge border, the pin edges. The column is a
  // class on each feature; the grid places them.
  const maybe = (range, name, icon, label, column) => {
    if (!range || range.max <= 0) return;
    const text = range.min > 0 ? name : `${name} (?)`;
    features.push(`<div class="factory-feature ${column}" title="${escapeHtml(label)}">${icon}<span>${escapeHtml(text)}</span></div>`);
  };
  const fixed = (icon, text, label, column) =>
    features.push(`<div class="factory-feature ${column}" title="${escapeHtml(label)}">${icon}<span>${escapeHtml(text)}</span></div>`);
  // Right column: level-related.
  fixed(ICONS.grid(), sizeWord(s.width, s.height), `Board size: ${sizeWord(s.width, s.height)}`, 'level');
  maybe(s.survivalTurnCount, 'Survival', ICONS.clock(), 'Survive that many turns', 'level');
  if (s.orderObjective) fixed(ICONS.order(), 'Ordered', 'Diamonds must be collected in order', 'level');
  if (s.edgeTop || s.edgeBottom || s.edgeLeft || s.edgeRight) {
    fixed(ICONS.edge(), 'Edge border', 'The board is ringed with edge cells', 'level');
  }
  if (s.pinEdges && s.pinEdges !== 'bottom') {
    fixed(ICONS.edge(), `Pins: ${s.pinEdges}`, `Pin edges: ${s.pinEdges}`, 'level');
  }
  // Left column: in-game types.
  maybe(s.enemyCount, 'Enemies', ICONS.circle('#f57a81'), 'Enemies', 'in-game');
  // Endpoints are the waypoints in play (Sam calls them waypoints).
  maybe(s.endPoints, 'Waypoints', ICONS.hexRing('#44d6a0'), 'Waypoints', 'in-game');
  maybe(s.lures, 'Lures', ICONS.hexRing('#f57a81'), 'Lures', 'in-game');
  maybe(s.collectables, 'Diamonds', ICONS.diamond(), 'Diamonds', 'in-game');
  maybe(s.wallSeedCount, 'Walls', ICONS.wall(), 'Walls', 'in-game');
  return features.join('');
}

// The card name opens the factory's own page (editable there, with
// the play buttons — Generate lives there now, not on the card),
// and the card's background IS the factory's own colour (Sam, Nov
// 30). The title is the short name (no "Stage N — " prefix) and
// there is no description line — just the feature list. The colour
// dot is gone: it would be invisible against a card of the same
// colour. A non-generatable factory still gets its note.
//
// The card also carries three relative shades of its own colour
// (Sam, Nov 30): --fc-title is the background 60% darker and
// --fc-value is the background 60% lighter — the contrast bumped up
// from 40% (v71) so the text reads more clearly — and --fc-icon is
// the background 80% lighter, whiter than the value text but not
// fully white, for the icons that are meant to read light (the grid,
// clock, order, edge and wall icons, which use currentColor). The
// border matches the title. The badges keep their own colours.
//
// The whole card is a link to the factory's own page (Sam, Nov 30):
// a stretched link covers the card, so tapping anywhere on it opens
// the factory — the name is plain text now, not a nested link.
function cardHtml(factory, { edited = false, custom = false } = {}) {
  const s = factory.settings;
  const badges = [];
  if (edited) badges.push('<span class="tag-edited">edited</span>');
  if (custom) badges.push('<span class="tag-custom">custom</span>');
  if (factory.generatable === false) badges.push('<span class="tag-dead">not generatable</span>');
  const actions = factory.generatable === false
    ? `<p class="factory-note">${escapeHtml((factory.gaps && factory.gaps[0]) || 'Not generatable.')}</p>`
    : '';
  const color = factory.color || '#5F869F';
  return `<article class="factory-card" style="background-color: ${escapeHtml(color)}; --fc-title: ${darken(color, 0.6)}; --fc-value: ${lighten(color, 0.6)}; --fc-icon: ${lighten(color, 0.8)}">
    <a class="factory-card-link" href="factory.html?id=${encodeURIComponent(factory.id)}" aria-label="Open ${escapeHtml(shortName(factory.name))} factory"></a>
    <h3>${escapeHtml(shortName(factory.name))}${badges.join('')}</h3>
    <div class="factory-features">${featuresFor(s)}</div>
    ${actions}
  </article>`;
}

// ---- Loading ----

async function loadFactories() {
  let index = { factories: [] };
  try {
    index = await fetch('factories/index.json').then((r) => r.json());
  } catch { /* no factories yet */ }
  const overrides = readStore(FACTORY_OVERRIDE_KEY);
  const custom = readStore(CUSTOM_FACTORY_KEY);

  const docs = [];
  for (const entry of index.factories) {
    try {
      const doc = await fetch(`factories/${encodeURIComponent(entry.id)}.json`).then((r) => r.json());
      docs.push({ doc: applyFactoryOverride(doc, overrides[doc.id]), edited: !!overrides[doc.id] });
    } catch { /* skip a missing factory file */ }
  }
  return { docs, custom: Object.values(custom) };
}

async function render() {
  const { docs, custom } = await loadFactories();
  const story = docs.filter(({ doc }) => !doc.id.startsWith('ai-'));
  $('storyGrid').innerHTML = story.map(({ doc, edited }) => cardHtml(doc, { edited })).join('');
  if (custom.length) {
    $('customSection').hidden = false;
    $('customEmpty').hidden = true;
    $('customGrid').innerHTML = custom
      .map((doc) => cardHtml(doc, { custom: true }))
      .join('');
  } else {
    $('customSection').hidden = true;
    $('customEmpty').hidden = false;
  }
}

// "+ New factory" creates the doc, saves it to the custom store so
// its page can load it, and opens that page.
$('addFactoryBtn').addEventListener('click', () => {
  const doc = { ...newFactoryDoc(), custom: true };
  const custom = readStore(CUSTOM_FACTORY_KEY);
  custom[doc.id] = doc;
  writeStore(CUSTOM_FACTORY_KEY, custom);
  location.href = `factory.html?id=${encodeURIComponent(doc.id)}`;
});

render();
