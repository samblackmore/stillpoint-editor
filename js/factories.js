// Factories page — a card per generator factory, with icon chips for
// what it contains, a pencil on each card to edit it, and a "+ New
// factory" button to add one. Data comes from factories/index.json +
// one JSON per factory; saved edits and custom factories come from
// the same localStorage keys the menu's factory editor uses. The
// editor panel uses the shared factory-editor module, so it covers
// every field (Sam, Nov 28).
import {
  buildFactoryForm, fillFactoryForm, readFactoryForm,
  applyFactoryOverride, newFactoryDoc,
} from './factory-editor.js?v=61';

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
  wall: () => svg(`<polygon points="8,1.2 14,4.6 14,11.4 8,14.8 2,11.4 2,4.6"/>`, 'rgba(255,255,255,0.4)'),
  clock: () =>
    `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 4.8V8l2.4 1.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  order: () =>
    `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  edge: () =>
    `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="1" fill="none" stroke="currentColor" stroke-width="2"/></svg>`,
  pencil: () =>
    `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M11.5 1.8a1.8 1.8 0 0 1 2.7 2.7L4.9 13.8l-3.4.7.7-3.4Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
};

// A min–max range: equal ends show as ×N ("×1"), different ends as "1–3".
const rangeText = (r) => (r.min === r.max ? `×${r.min}` : `${r.min}–${r.max}`);
const sizeText = (w, h) => {
  const fw = w.min === w.max ? `${w.min}` : `${w.min}–${w.max}`;
  const fh = h.min === h.max ? `${h.min}` : `${h.min}–${h.max}`;
  return `${fw} × ${fh}`;
};
const itemText = (it) => {
  const t = rangeText(it);
  return it.mustCollectAtLeast > 0 ? `${t} · ≥${it.mustCollectAtLeast}` : t;
};

function chipsFor(s) {
  const chips = [];
  const chip = (icon, text, label) =>
    chips.push(`<span class="chip" title="${escapeHtml(label)}">${icon}<span>${escapeHtml(text)}</span></span>`);
  chip(ICONS.grid(), sizeText(s.width, s.height), `Grid size: ${sizeText(s.width, s.height)}`);
  chip(ICONS.circle('#ffc700'), `×${s.playerCount}`, `Players: ${s.playerCount}`);
  if (s.enemyCount.max > 0) {
    chip(ICONS.circle('#f57a81'), rangeText(s.enemyCount), `Enemies: ${s.enemyCount.min} to ${s.enemyCount.max}`);
  }
  if (s.endPoints.max > 0) {
    chip(ICONS.hexRing('#44d6a0'), itemText(s.endPoints), `Endpoints: ${s.endPoints.min} to ${s.endPoints.max}`);
  }
  if (s.lures.max > 0) {
    chip(ICONS.hexRing('#f57a81'), rangeText(s.lures), `Lures: ${s.lures.min} to ${s.lures.max}`);
  }
  if (s.collectables.max > 0) {
    chip(ICONS.diamond(), itemText(s.collectables), `Diamonds: ${s.collectables.min} to ${s.collectables.max}`);
  }
  chip(ICONS.wall(), `${rangeText(s.wallSeedCount)} · ${s.wallDensity}`,
    `Wall seeds: ${s.wallSeedCount.min} to ${s.wallSeedCount.max}, ${s.wallDensity} density`);
  if (s.survivalTurnCount.max > 0) {
    const t = s.survivalTurnCount;
    chip(ICONS.clock(), t.min === t.max ? `${t.min} turns` : `${t.min}–${t.max} turns`,
      `Survive: ${t.min} to ${t.max} turns`);
  }
  if (s.orderObjective) chip(ICONS.order(), 'ordered', 'Diamonds must be collected in order');
  if (s.edgeTop || s.edgeBottom || s.edgeLeft || s.edgeRight) {
    chip(ICONS.edge(), 'edge border', 'The board is ringed with edge cells');
  }
  if (s.pinEdges && s.pinEdges !== 'bottom') {
    chip(ICONS.edge(), `pins: ${s.pinEdges}`, `Pin edges: ${s.pinEdges}`);
  }
  return chips.join('');
}

function cardHtml(factory, { edited = false, custom = false } = {}) {
  const s = factory.settings;
  const badges = [];
  if (edited) badges.push('<span class="tag-edited">edited</span>');
  if (custom) badges.push('<span class="tag-custom">custom</span>');
  if (factory.generatable === false) badges.push('<span class="tag-dead">not generatable</span>');
  const actions = factory.generatable === false
    ? `<p class="factory-note">${escapeHtml((factory.gaps && factory.gaps[0]) || 'Not generatable.')}</p>`
    : `<div class="factory-actions"><a class="btn primary" href="index.html?random&amp;factory=${encodeURIComponent(factory.id)}">Generate →</a></div>`;
  return `<article class="factory-card">
    <h3><span class="factory-color" style="--fc:${escapeHtml(factory.color || '#5F869F')}"></span><a href="index.html?factory=${encodeURIComponent(factory.id)}">${escapeHtml(factory.name)}</a>${badges.join('')}<button class="icon-btn pencil-btn" type="button" data-edit="${encodeURIComponent(factory.id)}" data-custom="${custom ? '1' : ''}" aria-label="Edit ${escapeHtml(factory.name)}" title="Edit factory">${ICONS.pencil()}</button></h3>
    <p class="factory-theme">${escapeHtml(factory.theme || '')}</p>
    <div class="factory-chips">${chipsFor(s)}</div>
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

// ---- Editor ----

let editingFactory = null;
// Deleting a custom factory is a two-tap confirm, inline in the
// button — the old native confirm() is auto-cancelled by automated
// browsers, so the delete never ran there (live check, Nov 28).
// First tap arms it, second tap deletes.
let deleteArmed = false;

function showEditor(factory) {
  editingFactory = factory;
  deleteArmed = false;
  const edited = !factory.custom && !!readStore(FACTORY_OVERRIDE_KEY)[factory.id];
  $('factoryEditName').innerHTML = `${escapeHtml(factory.name)}${edited ? ' <span class="tag-edited">edited</span>' : ''}`;
  fillFactoryForm(factory);
  $('factoryEditorPanel').hidden = false;
  $('factoryResetBtn').textContent = factory.custom ? 'Delete factory' : 'Reset to shipped';
  $('factoryEditStatus').textContent = '';
  $('factoryEditorPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function saveEditing() {
  if (!editingFactory) return null;
  const doc = readFactoryForm(editingFactory);
  if (editingFactory.custom) {
    const custom = readStore(CUSTOM_FACTORY_KEY);
    custom[doc.id] = { ...doc, custom: true };
    writeStore(CUSTOM_FACTORY_KEY, custom);
  } else {
    const overrides = readStore(FACTORY_OVERRIDE_KEY);
    const { custom: _custom, ...toStore } = doc;
    overrides[doc.id] = toStore;
    writeStore(FACTORY_OVERRIDE_KEY, overrides);
  }
  editingFactory = doc;
  return doc;
}

async function findFactory(id) {
  const { docs, custom } = await loadFactories();
  const found = docs.find(({ doc }) => doc.id === id);
  if (found) return { ...found.doc, custom: false };
  const c = custom.find((doc) => doc.id === id);
  if (c) return { ...c, custom: true };
  return null;
}

// The pencil on a card (event delegation — the cards are rendered
// as HTML). data-custom tells us whether it lives in the custom
// store or is a shipped factory with an override.
document.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('[data-edit]');
  if (!btn) return;
  const id = decodeURIComponent(btn.dataset.edit);
  const factory = await findFactory(id);
  if (!factory) return;
  factory.custom = btn.dataset.custom === '1';
  showEditor(factory);
});

$('addFactoryBtn').addEventListener('click', () => {
  showEditor({ ...newFactoryDoc(), custom: true });
});

$('factorySaveBtn').addEventListener('click', async () => {
  const doc = saveEditing();
  if (!doc) return;
  await render();
  showEditor(editingFactory);
  $('factoryEditStatus').textContent = 'Saved — generating from this factory now uses your settings.';
});

$('factoryGenerateBtn').addEventListener('click', () => {
  const doc = saveEditing();
  if (!doc) return;
  location.href = `index.html?random&factory=${encodeURIComponent(doc.id)}`;
});

$('factoryResetBtn').addEventListener('click', async () => {
  if (!editingFactory) return;
  if (editingFactory.custom) {
    if (!deleteArmed) {
      deleteArmed = true;
      $('factoryResetBtn').textContent = 'Tap again to delete';
      $('factoryEditStatus').textContent = `Tap "Tap again to delete" to permanently delete "${editingFactory.name}".`;
      return;
    }
    deleteArmed = false;
    const custom = readStore(CUSTOM_FACTORY_KEY);
    delete custom[editingFactory.id];
    writeStore(CUSTOM_FACTORY_KEY, custom);
    $('factoryEditorPanel').hidden = true;
    editingFactory = null;
    await render();
    return;
  }
  const overrides = readStore(FACTORY_OVERRIDE_KEY);
  delete overrides[editingFactory.id];
  writeStore(FACTORY_OVERRIDE_KEY, overrides);
  const factory = await findFactory(editingFactory.id);
  await render();
  if (factory) {
    showEditor(factory);
    $('factoryEditStatus').textContent = 'Reset — back to the shipped settings.';
  } else {
    $('factoryEditorPanel').hidden = true;
    editingFactory = null;
  }
});

$('factoryDownloadBtn').addEventListener('click', () => {
  if (!editingFactory) return;
  const doc = readFactoryForm(editingFactory);
  delete doc.custom;
  const blob = new Blob([JSON.stringify(doc, null, 1) + '\n'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${editingFactory.id}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  $('factoryEditStatus').textContent = 'Downloaded — commit the file to factories/ to ship it.';
});

$('factoryCloseBtn').addEventListener('click', () => {
  $('factoryEditorPanel').hidden = true;
  editingFactory = null;
});

// The editor form is built once from the shared factory-editor
// module (it covers every field).
buildFactoryForm($('factoryFormHost'));
render();
