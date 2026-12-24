# FOCI Prep Tool: how it is tested

Adapted from the SF 328 tool's RUN_TESTS.md. Two suites and five build checks,
each a different kind of evidence.

| Check | Runs in | Proves |
|---|---|---|
| `foci_regression.js` (`npm test`) | jsdom, real IndexedDB (fake-indexeddb), every network API replaced by a recorder | the rules, the engine, the UI, adoption and export, storage, escaping, no network calls |
| `browser_smoke.js` | headless Chrome or Edge | what jsdom cannot: the Content-Security-Policy, Web Crypto, a real download |
| `check_scripts.py` | Node | every script block of the release and the demo parses |
| `build_release.py --check` | Python | the release is the byte-for-byte build of `src/foci_app.html`, and its CSP carries the SHA-256 of its one script block |
| `make_demo.py --check` | Python | the demo is the release plus `demo_seed.html`, with the seed script's hash added to the CSP |
| `make_rule_catalog.py --check` | Node and Python | `02_DOCS/FOCI_Rule_Catalog.md` matches the rules in the build |
| `package_release.py --check` | Python | a release stages with `SHA256SUMS.txt` naming one demo, the GitHub Pages page is that demo byte for byte, and each packaging check can fail |

## Running them

Node 24 or later and Python 3.9 or later. From the repository root:

```
npm ci --ignore-scripts
python 01_TOOL/check_scripts.py
python 01_TOOL/build_release.py --check
python 01_TOOL/make_demo.py --check
python 01_TOOL/make_rule_catalog.py --check
python 01_TOOL/package_release.py --check
npm test
node 01_TOOL/browser_smoke.js 01_TOOL/FOCI_Prep_Tool_v0.1.1.HTM
node 01_TOOL/browser_smoke.js 01_TOOL/FOCI_Prep_Tool_v0.1.1_DEMO.HTM
```

The full suite takes two to three minutes. Each command exits 0 when everything
passed and 1 otherwise, naming the failures. Run `check_scripts.py` first: a
broken script block is dropped silently by both the browser and jsdom, so the
suite could pass with a whole block dead.

- **`foci_regression.js`** tests the release named by `RELEASE_VERSION` in
  `src/foci_app.html`, or the file named on the command line. It prints the
  tested file's SHA-256 first and `PASS n   FAIL n` last. An asynchronous test
  that runs past its time limit is recorded as a failure by name and the run
  continues.
- **`browser_smoke.js`** finds Chrome or Edge in their standard install
  locations; set `FOCI_BROWSER_PATH` otherwise. `FOCI_BROWSER_CI=1` drops
  Chrome's sandbox for a hosted CI runner and is not used locally. It uses
  Node built-ins only. It leaves screenshots and the downloaded backup in
  `01_TOOL/.test_out/` (ignored by Git).
- **The cross-tool section** of the suite (T11, optional) runs only when the
  SF 328 tool's clone is present beside this repository or named by the
  `SF328_REF` environment variable. Without it the suite prints a SKIP line for
  the vocabulary and cross-tool checks and still passes. The hosted CI workflow
  has no clone, so those checks run only on a maintainer's machine.

## `foci_regression.js`: what it covers

Sections are labeled with the test-plan numbers of `docs/DESIGN.md` section 14.

| Section | Area |
|---|---|
| T1 | The shipped file: one script block, the pinned CSP, no `eval`, `new Function`, string timers, `import()`, network API or external URL; version agrees with the name |
| T2 | The rule table: unique IDs; every rule has a severity, title, reason and reference; none throws on a blank record; the build's IDs and severities equal `docs/design/rules.md` |
| T3 | Every rule fires on its case and not on the clean fixture |
| T4 | Boundaries (4.99 against 5, 9.99 against 10, 14.99 against 15, exactly 50 against 50.01 of the vote), dual nationals, same country against different countries |
| T5 | The scenario engine: each operation, order, orphans, the whitelist of settable paths, the baseline left unchanged |
| T6 | The outcome logic and the substance check, including staleness |
| T7 | The instrument tier indication and the cost slot |
| T8 | The required statements and the disclaimer, verbatim, on every view and in the export |
| T9 | Reporting warnings and eligibility notes |
| T10 | The tool never suggests a change: phrase lint, and no control creates an operation except the user's own add, change and remove |
| T11 | Adoption and export gating; the export envelope and its hash; optional cross-tool checks |
| T12 | Storage and backup: round trip, reload, hash and count refusal, tampered file refused, prototype keys stripped, oversize file refused |
| T13 | Escaping: hostile text typed into text fields renders as text everywhere |
| T14 | No network: the jsdom walk-through ends with zero network calls (the browser half is `browser_smoke.js`) |
| T15 | Workflow pins: every `uses:` in `.github/workflows/` names a full commit SHA with the tag in a comment |

T2 is also what keeps `docs/design/rules.md` and the shipped code in step:
change a rule's ID or severity in only one of them and the suite fails.

## `browser_smoke.js`: what it checks

It opens the build from disk in a fresh, throwaway browser profile and:

- confirms the title and header label agree with the file name, the browser's
  IndexedDB is the store, Web Crypto is present and hashes correctly;
- creates an entity through the UI and sees it on the dashboard;
- takes a full backup, compares the file that landed in the download folder
  with what the page produced, and checks its format, record count and SHA-256;
- confirms a `fetch` from the page is blocked by the CSP (T14);
- puts injected markup with inline event handlers into the page and confirms
  the CSP blocks them (`script-src` allows only the page's own script, by
  hash), so nothing runs;
- builds a crafted backup (an adopted scenario's snapshot with a factor number
  that breaks out of an attribute, count and SHA-256 recomputed), confirms
  import refuses it by name, and confirms the same hostile value renders as
  inert text;
- fails on any load error, uncaught exception or console error.

Against the demo build it also checks that the seed ran: one fictitious entity,
two scenarios of which one is adopted, and the demonstration banner.

## The demo

`demo_seed.html` is appended to the release by `make_demo.py` to make
`FOCI_Prep_Tool_v0.1.1_DEMO.HTM`. Every name in it is invented ("Freedonia" is
a made-up country). It builds its records by calling the tool's own functions,
so the adopted scenario carries the tool's own frozen snapshot. It seeds only
an empty store. The main release is never changed by it.

## Notes for whoever maintains this

- **Drive the UI, not just the data layer.** A rule that passes in isolation can
  still be unreachable from the form.
- **A test that cannot fail proves nothing.** When you add one, break the code
  it guards and watch it fail before you trust it.
- **Check the artifact, not the report that it was produced.** After a change
  that reaches a screen, open the release in a browser and look.
