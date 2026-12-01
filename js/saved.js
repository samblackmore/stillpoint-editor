// Saved levels page — lists the local collection, plays and deletes
// entries, and exports the whole collection as one JSON file to share
// with Gubbins for committing to saved-levels/ in the repo.
import { readSavedLevels, removeSavedLevel, exportCollection } from './saved-levels.js?v=81';

const $ = (id) => document.getElementById(id);

function fmtDate(iso) {
  try {
    return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch { return ''; }
}

function render() {
  const levels = readSavedLevels();
  const grid = $('savedGrid');
  grid.innerHTML = '';
  $('savedEmpty').hidden = levels.length > 0;
  $('exportSavedBtn').disabled = levels.length === 0;
  for (const entry of levels) {
    const card = document.createElement('article');
    card.className = 'factory-card';
    const title = document.createElement('h3');
    const a = document.createElement('a');
    a.href = `index.html?saved=${encodeURIComponent(entry.id)}`;
    a.textContent = entry.name;
    title.appendChild(a);
    if (entry.completed) {
      const badge = document.createElement('span');
      badge.className = 'tag-edited';
      badge.textContent = 'completed';
      title.appendChild(badge);
    }
    card.appendChild(title);
    const meta = document.createElement('p');
    meta.className = 'small';
    const bits = [];
    if (entry.factoryName) bits.push(entry.factoryName);
    if (entry.seed) bits.push(`seed ${entry.seed}`);
    bits.push(`${entry.moves} moves`);
    bits.push(`${entry.walls} walls`);
    if (entry.savedAt) bits.push(fmtDate(entry.savedAt));
    meta.textContent = bits.join(' · ');
    card.appendChild(meta);
    const row = document.createElement('div');
    row.className = 'btn-row';
    const play = document.createElement('a');
    play.className = 'btn primary';
    play.href = `index.html?saved=${encodeURIComponent(entry.id)}`;
    play.textContent = 'Play';
    row.appendChild(play);
    // Two-tap delete, like the factory delete — a saved level is easy
    // to lose by accident and annoying to re-earn.
    const del = document.createElement('button');
    del.className = 'btn';
    del.type = 'button';
    del.textContent = 'Delete';
    del.addEventListener('click', () => {
      if (!del.dataset.armed) {
        del.dataset.armed = '1';
        del.textContent = 'Tap again to delete';
        return;
      }
      removeSavedLevel(entry.id);
      render();
    });
    row.appendChild(del);
    card.appendChild(row);
    grid.appendChild(card);
  }
}

$('exportSavedBtn').addEventListener('click', () => {
  const levels = readSavedLevels();
  if (!levels.length) return;
  const blob = new Blob([exportCollection(levels)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'stillpoint-saved-levels.json';
  a.click();
  URL.revokeObjectURL(a.href);
  $('exportStatus').textContent = `Exported ${levels.length} saved level${levels.length === 1 ? '' : 's'} — send the file to Gubbins to commit to saved-levels/.`;
});

render();
