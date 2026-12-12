/* Print the build's own rule table as JSON.

   make_rule_catalog.py turns this into the rule catalog. The rules are read
   from the running build, not parsed out of its source text: loading the file
   and reading RULES gives exactly what the tool enforces.

   Adapted from the SF 328 tool's dump_rules.js (sf328-ref v1.0.0, 019e17d,
   MIT, same author).

   Usage: node dump_rules.js [FOCI_Prep_Tool_vX.Y.Z.HTM]
   With no argument it reads the release named by RELEASE_VERSION in the source. */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

function defaultBuild() {
  const src = fs.readFileSync(path.join(__dirname, 'src', 'foci_app.html'), 'utf8');
  const m = src.match(/const RELEASE_VERSION='(\d+\.\d+\.\d+)';/);
  if (!m) { console.error('RELEASE_VERSION not found in the source'); process.exit(2); }
  return path.join(__dirname, 'FOCI_Prep_Tool_v' + m[1] + '.HTM');
}
const file = process.argv[2] || defaultBuild();
const dom = new JSDOM(fs.readFileSync(file, 'utf8'), {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: new VirtualConsole()
});
const w = dom.window;
(async () => {
  await w.eval('window.FOCI_READY');
  const out = JSON.parse(w.eval(`JSON.stringify({
    release: RELEASE_VERSION, edition: FORM_EDITION,
    rules: RULES.map(r => ({id: r.id, sev: r.sev, area: r.area, title: r.title, why: r.why, ref: r.ref, item: r.item || ''}))
  })`));
  process.stdout.write(JSON.stringify(out, null, 1) + '\n');
  w.close();
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
