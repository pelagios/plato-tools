// A Vite plugin that writes the map-image tool's name into index.html where the page marks it (its card,
// its card's "More", its heading: an empty element, or a comment where only text will do), in the dev server and in the build alike. The name is kept in one place,
// TOOL_NAME in src/engine/georef/author.js (it is not yet confirmed), and read from that file's text here:
// the page's own script does not import that module for it, since importing it would bring the whole of
// src/engine/georef/ into what the page loads as it starts (114 kB, measured, December 2026), where the
// tool is otherwise loaded only when it is opened. A page without the marks, or a module without the
// name, is an error, never a card with no name.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const NAME_MARK = '<span data-georef-name></span>';
// Where an element of its own would not do (inside a card's hidden words, read as one text): the name alone.
export const NAME_TEXT_MARK = '<!-- georef-name -->';
const AUTHOR = fileURLToPath(new URL('../src/engine/georef/author.js', import.meta.url));
const PAGE = fileURLToPath(new URL('../index.html', import.meta.url));
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The tool's name, as src/engine/georef/author.js gives it. */
export function toolName(source = readFileSync(AUTHOR, 'utf8')) {
  const m = /^export const TOOL_NAME = '([^'\\\n]+)';/m.exec(source);
  if (!m) throw new Error("src/engine/georef/author.js has no line “export const TOOL_NAME = '…';” for the page to take the tool's name from");
  return m[1];
}
/** `html` with every mark filled with the name. */
export function named(html, name = toolName()) {
  if (!html.includes(NAME_MARK)) throw new Error(`index.html has no ${NAME_MARK} for the tool's name`);
  return html.replaceAll(NAME_MARK, `<span data-georef-name>${esc(name)}</span>`).replaceAll(NAME_TEXT_MARK, esc(name));
}
export function toolNamePlugin() {
  return {
    name: 'plato-tool-name',
    transformIndexHtml: { order: 'pre', handler(html, ctx) { return (ctx?.filename || '').replace(/\\/g, '/') === PAGE ? named(html) : html; } },
  };
}
