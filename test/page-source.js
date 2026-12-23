// The main page's own code as text, for the tests that hold it to something its source shows: src/app.js, where the page
// starts, and its modules (src/page/), one after another. An import in a module is of '../engine/…', in app.js of './…'.
import { readFileSync, readdirSync } from 'node:fs';

const SRC = new URL('../src/', import.meta.url);
/** The files of the page's own code, as addresses. */
export const pageFiles = () => [new URL('app.js', SRC), ...readdirSync(new URL('page/', SRC)).filter((f) => f.endsWith('.js')).sort().map((f) => new URL(`page/${f}`, SRC))];
/** All of it, as one text. */
export const pageSource = () => pageFiles().map((f) => readFileSync(f, 'utf8')).join('\n');
