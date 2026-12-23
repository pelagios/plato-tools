// The source of Methodos on the page, for the checks that read it as text: every file of src/methodos/, by its path and all
// together, so that a part added there, or code moved from one to another, is still read. (page.js puts the parts together.)
import { readFileSync, readdirSync } from 'node:fs';

const DIR = new URL('../src/methodos/', import.meta.url);
export const FILES = Object.fromEntries(readdirSync(DIR).filter((f) => f.endsWith('.js')).map((f) => [`src/methodos/${f}`, readFileSync(new URL(f, DIR), 'utf8')]));
export const PAGE = Object.values(FILES).join('\n');
