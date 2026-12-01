// Factory page — one factory's own page (Sam, Nov 30). Tapping a
// factory in the list lands here; the editor form is right on the
// page, already editable — no pencil, no scrolling to a panel —
// above the same play buttons the card had. Data comes from
// factories/index.json + one JSON per factory; saved edits and custom
// factories come from the same localStorage keys the menu editor uses.
import {
  buildFactoryForm, fillFactoryForm, readFactoryForm,
  applyFactoryOverride,
} from './factory-editor.js?v=78';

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

let factory = null;
// Deleting a custom factory is a two-tap confirm, inline in the
// button — the old native confirm() is auto-cancelled by automated
// browsers, so the delete never ran there (live check, Nov 28).
// First tap arms it, second tap deletes.
let deleteArmed = false;

async function loadFactory(id) {
  const custom = readStore(CUSTOM_FACTORY_KEY);
  if (custom[id]) return { ...custom[id], custom: true };
  const overrides = readStore(FACTORY_OVERRIDE_KEY);
  try {
    const index = await fetch('factories/index.json').then((r) => r.json());
    const entry = index.factories.find((f) => f.id === id);
    if (!entry) return null;
    const doc = await fetch(`factories/${encodeURIComponent(id)}.json`).then((r) => r.json());
    return { ...applyFactoryOverride(doc, overrides[id]), custom: false };
  } catch { return null; }
}

function saveFactory() {
  if (!factory) return null;
  const doc = readFactoryForm(factory);
  if (factory.custom) {
    const custom = readStore(CUSTOM_FACTORY_KEY);
    custom[doc.id] = { ...doc, custom: true };
    writeStore(CUSTOM_FACTORY_KEY, custom);
  } else {
    const overrides = readStore(FACTORY_OVERRIDE_KEY);
    const { custom: _custom, ...toStore } = doc;
    overrides[doc.id] = toStore;
    writeStore(FACTORY_OVERRIDE_KEY, overrides);
  }
  factory = doc;
  return doc;
}

function renderFactory() {
  const edited = !factory.custom && !!readStore(FACTORY_OVERRIDE_KEY)[factory.id];
  document.title = `${factory.name} — Stillpoint`;
  $('crumbName').textContent = factory.name;
  $('factoryName').innerHTML = `${escapeHtml(factory.name)}${edited ? ' <span class="tag-edited">edited</span>' : ''}${factory.custom ? ' <span class="tag-custom">custom</span>' : ''}`;
  $('factoryTheme').textContent = factory.theme || '';
  if (factory.generatable === false) {
    $('playRow').hidden = true;
    $('notGeneratable').hidden = false;
    $('notGeneratable').textContent = (factory.gaps && factory.gaps[0]) || 'Not generatable.';
    $('factoryGenerateBtn').disabled = true;
  } else {
    $('playRow').hidden = false;
    $('notGeneratable').hidden = true;
    $('factoryGenerateBtn').disabled = false;
    $('generateBtn').href = `index.html?random&factory=${encodeURIComponent(factory.id)}`;
  }
  $('factoryResetBtn').textContent = factory.custom ? 'Delete factory' : 'Reset to shipped';
  fillFactoryForm(factory);
}

$('factorySaveBtn').addEventListener('click', () => {
  const doc = saveFactory();
  if (!doc) return;
  renderFactory();
  $('factoryEditStatus').textContent = 'Saved — generating from this factory now uses your settings.';
});

$('factoryGenerateBtn').addEventListener('click', () => {
  const doc = saveFactory();
  if (!doc) return;
  location.href = `index.html?random&factory=${encodeURIComponent(doc.id)}`;
});

$('factoryResetBtn').addEventListener('click', async () => {
  if (!factory) return;
  if (factory.custom) {
    if (!deleteArmed) {
      deleteArmed = true;
      $('factoryResetBtn').textContent = 'Tap again to delete';
      $('factoryEditStatus').textContent = `Tap "Tap again to delete" to permanently delete "${factory.name}".`;
      return;
    }
    deleteArmed = false;
    const custom = readStore(CUSTOM_FACTORY_KEY);
    delete custom[factory.id];
    writeStore(CUSTOM_FACTORY_KEY, custom);
    location.href = 'factories.html';
    return;
  }
  const overrides = readStore(FACTORY_OVERRIDE_KEY);
  delete overrides[factory.id];
  writeStore(FACTORY_OVERRIDE_KEY, overrides);
  factory = await loadFactory(factory.id);
  deleteArmed = false;
  if (factory) {
    renderFactory();
    $('factoryEditStatus').textContent = 'Reset — back to the shipped settings.';
  } else {
    location.href = 'factories.html';
  }
});

$('factoryDownloadBtn').addEventListener('click', () => {
  if (!factory) return;
  const doc = readFactoryForm(factory);
  delete doc.custom;
  const blob = new Blob([JSON.stringify(doc, null, 1) + '\n'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${factory.id}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  $('factoryEditStatus').textContent = 'Downloaded — commit the file to factories/ to ship it.';
});

// The editor form is built once from the shared factory-editor
// module (it covers every field).
buildFactoryForm($('factoryFormHost'));

const id = new URLSearchParams(location.search).get('id');
if (!id) {
  $('factoryName').textContent = 'No factory selected';
  $('factoryTheme').textContent = 'Pick a factory from the list.';
  $('playRow').hidden = true;
  $('factoryFormHost').hidden = true;
} else {
  factory = await loadFactory(id);
  if (!factory) {
    $('factoryName').textContent = 'Factory not found';
    $('factoryTheme').textContent = `There is no factory with id "${id}".`;
    $('playRow').hidden = true;
    $('factoryFormHost').hidden = true;
  } else {
    renderFactory();
  }
}
