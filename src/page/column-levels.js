// Hermes: the regions a place lies in: "within" columns and their levels, and a column split into several.
import { datesHint } from './column-dates.js';
import { COLUMN_WORDS } from '../engine/words.js';
import { levelChoices, isCountryHeading } from '../engine/hermes/columns.js';
import { COUNTRY_HINT } from '../engine/plain.js';
import { $, table, escapeHtml, isPlain } from './shared.js';
import { whenReleased } from '../lib/press.js';
import { renderColumnWarnings } from './columns.js';
import { lockColumns } from './column-offers.js';

// ---- Hermes: the regions a place lies in ("within" columns, and a column split into levels) -------
// A "within" column has a level beside its choice (1 the widest); a split column, its separator, its
// levels (narrowest first) and whether its first part is the place's name. Levels are positional:
// a column newly read as a region takes the next level; choosing a level another column has swaps
// the two; a column no longer a region gives its level up, and the rest close up (columns.js, within.js).
export const usedLevels = () => {
  const out = [];
  for (const [h, f] of Object.entries(table.columns.mapping)) {
    if (f === 'within' && Object.hasOwn(table.columns.levels, h)) out.push(table.columns.levels[h]);
    else if (f === 'split' && Object.hasOwn(table.columns.splits, h)) out.push(...table.columns.splits[h].levels);
  }
  return out;
};
export function extraControls(h, i) {
  const W = COLUMN_WORDS, c = table.columns;
  if (c.mapping[h] === 'note' && Object.hasOwn(c.dated, h) && !Object.values(c.mapping).some((f) => ['date', 'start', 'end'].includes(f))) {
    return `<small class="column-hint" data-hint="date">${escapeHtml(W.datesLook)} <button type="button" data-date-column="${i}" aria-label="${escapeHtml(W.datesUseLabel(h))}">${escapeHtml(W.datesUse)}</button></small>`;
  }
  if (c.mapping[h] === 'date') return datesHint(h, i);
  if (c.mapping[h] === 'note' && c.renamed.includes(h)) {
    return `<small class="column-hint" data-hint="names">${escapeHtml(W.namesLook)} <button type="button" data-names-column="${i}" aria-label="${escapeHtml(W.namesUseLabel(h))}">${escapeHtml(W.namesUse)}</button></small>`;
  }
  if (c.mapping[h] === 'within' && Object.hasOwn(c.levels, h)) {
    const options = levelChoices(c.levels[h], usedLevels()).map((l) => `<option value="${l}"${l === c.levels[h] ? ' selected' : ''}>${l}</option>`).join('');
    // A column headed as a country is also the lookup's country hint (hermes/columns.js isCountryHeading), said beside it.
    const hint = isCountryHeading(h) ? `<small class="column-hint" data-hint="country">${escapeHtml(COUNTRY_HINT)}</small>` : '';
    // One region has nothing to be put in order with.
    if (isPlain() && Object.values(c.mapping).filter((f) => f === 'within' || f === 'split').length < 2) return hint;
    return hint + ` <label class="column-level" data-tip="${escapeHtml(W.levelTip)}">${escapeHtml(W.level)} <select id="column-level-${i}" data-level-column="${i}" aria-label="${escapeHtml(W.levelLabel(h))}">${options}</select></label>`;
  }
  if (c.mapping[h] === 'split' && Object.hasOwn(c.splits, h)) {
    const sp = c.splits[h];
    return `<span class="column-split" data-tip="${escapeHtml(W.splitTip)}">`
      + `<label>${escapeHtml(W.splitOn)} <input type="text" id="column-split-sep-${i}" data-split-column="${i}" data-split="separator" value="${escapeHtml(sp.separator)}" size="4" spellcheck="false" autocomplete="off" aria-label="${escapeHtml(W.splitOnLabel(h))}"></label> `
      + `<label>${escapeHtml(W.splitLevels)} <input type="text" id="column-split-levels-${i}" data-split-column="${i}" data-split="levels" value="${escapeHtml(sp.levels.join(', '))}" size="8" spellcheck="false" autocomplete="off" aria-label="${escapeHtml(W.splitLevelsLabel(h))}"></label> `
      + `<label><input type="checkbox" id="column-split-name-${i}" data-split-column="${i}" data-split="firstIsName"${sp.firstIsName ? ' checked' : ''}> ${escapeHtml(W.splitName)}</label></span>`;
  }
  return '';
}
export function refreshExtras() {
  table.columns.headers.forEach((h, i) => { const el = $(`column-extra-${i}`); if (el) el.innerHTML = extraControls(h, i); });
  lockColumns();
}
// The parts of a column's examples, at most: the levels a split is first given, numbered widest (the last part) first.
export function splitDefault(h) {
  const separator = ', ';
  const most = Math.max(1, ...(table.columns.examples[h] || []).map((v) => v.split(separator.trim()).filter((x) => x.trim()).length));
  return { separator, levels: Array.from({ length: most }, (_, k) => most - k), firstIsName: false };
}
// The "within" columns renumbered 1 to n in their order, once one has gone (with no split, whose levels are typed).
export function closeUpLevels() {
  if (Object.values(table.columns.mapping).includes('split')) return;
  const within = table.columns.headers.filter((h) => table.columns.mapping[h] === 'within' && Object.hasOwn(table.columns.levels, h)).sort((a, b) => table.columns.levels[a] - table.columns.levels[b]);
  within.forEach((h, k) => { table.columns.levels[h] = k + 1; });
}
export function chooseLevel(i, level) {
  const h = table.columns.headers[i], was = table.columns.levels[h];
  const other = table.columns.headers.find((o) => o !== h && table.columns.mapping[o] === 'within' && table.columns.levels[o] === level);
  table.columns.levels[h] = level;
  table.columns.reasons[h] = COLUMN_WORDS.youChose;
  if (other !== undefined) {
    table.columns.levels[other] = was;
    table.columns.reasons[h] = COLUMN_WORDS.levelSwapped(other, level);
    const j = table.columns.headers.indexOf(other);
    table.columns.reasons[other] = COLUMN_WORDS.levelSwapped(h, was);
    $(`column-why-${j}`).textContent = table.columns.reasons[other];
  }
  $(`column-why-${i}`).textContent = table.columns.reasons[h];
  refreshExtras();
  renderColumnWarnings();
}
export function chooseSplit(i, what, el) {
  const W = COLUMN_WORDS, h = table.columns.headers[i], sp = table.columns.splits[h];
  if (what === 'firstIsName') sp.firstIsName = el.checked;
  else if (what === 'separator') {
    if (el.value === '') { $(`column-why-${i}`).textContent = W.splitSeparatorEmpty; el.value = sp.separator; return; }
    sp.separator = el.value;
  } else {
    const ls = el.value.split(/[\s,;]+/).filter(Boolean).map(Number);
    if (!ls.length || !ls.every((l) => Number.isInteger(l) && l >= 1) || new Set(ls).size !== ls.length) { $(`column-why-${i}`).textContent = W.splitLevelsBad; el.value = sp.levels.join(', '); return; }
    sp.levels = ls;
  }
  table.columns.reasons[h] = W.youChose;
  $(`column-why-${i}`).textContent = W.youChose;
  whenReleased(renderColumnWarnings);
}
