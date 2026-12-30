// A Vite plugin that puts Chronos's reader at an address of its own, chronos/ beside the page, for the page and for any
// other project: the modules of chronos/js as they are, tables.json made from chronos/data at this moment (it is never
// committed), the tables themselves, the notices that must travel with them, and the licences. The names carry no hash,
// so that an address given to somebody goes on working. In the dev server and in the build alike. And index.html there
// (src/chronos/landing.html), the address to give people: it opens Chronos at today's date.
import { readFileSync, readdirSync } from 'node:fs';
import { tablesJson } from '../chronos/tools/build.mjs';

const HOME = new URL('../chronos/', import.meta.url);
const TYPES = { html: 'text/html; charset=utf-8', mjs: 'text/javascript', json: 'application/json', csv: 'text/csv; charset=utf-8', md: 'text/plain; charset=utf-8', txt: 'text/plain; charset=utf-8' };

/** Every file served under chronos/: its path there, and a function that gives its content. */
export function chronosFiles() {
  const read = (path) => () => readFileSync(new URL(path, HOME));
  const files = new Map([['index.html', read('../src/chronos/landing.html')], ['tables.json', () => tablesJson()], ['notices.txt', read('notices.txt')], ['LICENSE.txt', read('LICENSE')], ['LICENSE-DATA.txt', read('LICENSE-DATA')]]);
  for (const f of readdirSync(new URL('js/', HOME))) if (f.endsWith('.mjs')) files.set(f, read(`js/${f}`));
  for (const f of readdirSync(new URL('data/', HOME))) files.set(`data/${f}`, read(`data/${f}`));
  return files;
}

export function chronosPlugin() {
  return {
    name: 'plato-chronos',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/chronos\/([^?]*)(?:\?.*)?$/.exec(req.url), name = m && decodeURIComponent(m[1] || 'index.html'), file = m && chronosFiles().get(name);
        if (!file) return next();
        res.setHeader('Content-Type', TYPES[name.split('.').pop()] ?? 'application/octet-stream');
        res.end(file());
      });
    },
    generateBundle() { for (const [name, content] of chronosFiles()) this.emitFile({ type: 'asset', fileName: `chronos/${name}`, source: content() }); },
  };
}
