# FOCI Prep Tool: security fact sheet

FOCI Prep Tool v0.1.0.

An offline, single-user drafting aid for working out how changes to an
entity's structure would affect the answers on the SF 328, *Certificate
Pertaining to Foreign Interests* (REV. 7/2026). One HTML file carries its own
JavaScript. It has no server, account, telemetry, remote data store or network
request, and the page's Content-Security-Policy makes the browser refuse one if
the code ever tried. It embeds no PDF library and no copy of the form.

## What it is

- **One offline HTML file**, one inline script block, no third-party code. No
  remote fonts, scripts or images. Citations are plain text, never links.
- **No dynamic code.** No `eval`, `new Function`, string timers, `import()`,
  service worker, or network API (`fetch`, `XMLHttpRequest`, `WebSocket`,
  `sendBeacon`, `EventSource`, `importScripts`).
- **Escaping.** User text reaches the page only through `esc()` or
  `textContent`; dialogs set `textContent`; buttons use `data-act` attributes
  with delegated listeners, never inline handlers built from data.
- **Printing** uses the browser's own print function and a print stylesheet.

## Content-Security-Policy

Pinned in `01_TOOL/build_release.py` as `PINNED_CSP`; the build fails if the
file's CSP meta tag differs from it:

```
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'
```

`'unsafe-inline'` is how a single file carries its own script; there is no
other origin to load it from. There is no `'unsafe-eval'`.

## Storage and recovery

Records are stored in the browser's IndexedDB (database `foci_prep_tool`,
store `records`), in the browser profile that opened the file. If IndexedDB is
unavailable, records fall back to `localStorage`, and **Settings → About** says
so. Theme and layout settings are in `localStorage`.

**Data at rest is not encrypted** (OD-10). A filled SF 328 is CUI (PROPIN,
FEDCON) [S01 header], and this tool holds the same facts plus planned
transactions. Treat browser storage, backups and exports as CUI: use the tool
only in an environment authorized for it, and store and send files under your
CUI procedures. The tool does not encrypt anything, and a lost browser profile
loses the records unless a backup exists.

## Backup, restore and export integrity

- **Full backup** (format `foci-prep-tool-backup`) writes the records to a JSON
  file with a **SHA-256** of their contents and a **record count**. Import
  refuses a file whose hash or count does not match, before anything is shown
  or imported.
- **Size limit.** A file over 20 MB is refused before it is parsed.
- **Prototype-key stripping.** Every imported record, and every scenario change,
  has prototype keys (`__proto__`, `constructor`, `prototype`) removed or
  refused, and is normalized to the current record shape.
- **Merge.** A record newer in the backup replaces yours; one the same age or
  older is left alone.
- **Scenario export** (format `foci-prep-sf328-handoff`, version 1) carries a
  SHA-256 of its payload, which the SF 328 tool's importer is to recompute and
  check before showing anything. The export is written only when you press the
  button, only for an adopted scenario with an adoption date and attestation,
  and it reads only the frozen snapshot.
- The hash detects damage and hand edits. It does not authenticate who made the
  file.

## Inputs and outputs

- **In:** what the operator types, and backup files the operator chooses.
- **Out:** backups, exports and the printed report, each only when the
  operator presses its button.

## What the tests cover

The regression suite (jsdom with fake-indexeddb, driving the built file) and
the browser smoke test cover fourteen areas (DESIGN.md section 14):

| # | Area |
|---|---|
| T1 | Shipped file: one script block, CSP equals the pinned string, no dynamic code, network API or external URL, version agrees with the file name |
| T2 | Rule table: unique IDs, required fields, no rule throws on a blank record, IDs and severities match `docs/design/rules.md` |
| T3 | Every rule fires on its case and not on the clean fixture |
| T4 | Boundaries: the form's percentage thresholds, the 50% vote line, dual nationals, affiliated groups, U.S.-organized affiliates |
| T5 | Scenario engine: each change type, order, orphans, whitelisted paths, prototype keys, baseline unchanged, Undetermined logic, projected versus actual revenue |
| T6 | Outcome classes, including each substance-check question blocking Negated, stale checks, provisional labels |
| T7 | Tier derivation, ranges, overlays, the empty cost slot, an uncited cost entry rejected |
| T8 | The three statements and the disclaimer, verbatim, on every view and in the export |
| T9 | Reporting rules for cleared entities only, eligibility rules for uncleared only, no day counts anywhere |
| T10 | Phrase lint so no message suggests a change; scenario order never depends on class or tier |
| T11 | Adoption and export gating, read-only adopted scenarios, reopen, snapshot-only export, envelope and hash, vocabulary match with the SF 328 tool |
| T12 | Storage round trip, `localStorage` fallback, backup hash and count refusal, tampered file, prototype keys, newer replaces older, oversize file |
| T13 | Hostile text renders as text on every view |
| T14 | No network: recorders on `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` see zero calls in a full walk-through; in a real browser a page `fetch` is blocked by the CSP and there are no load errors or console errors |

A passing run establishes tested behaviour. It is not a security assessment of
every browser, input file or set of facts.

## How to verify a release

The release `FOCI_Prep_Tool_vX.Y.Z.HTM` is built from one source,
`01_TOOL/src/foci_app.html`, and the build is reproducible byte for byte.

1. Run `python 01_TOOL/build_release.py --check`. It rebuilds the release in
   memory and fails if the committed file differs from its source.
2. The build also fails if the version in the source disagrees with the
   `<title>` or header label, if the CSP differs from `PINNED_CSP`, if there is
   more than one script block, or if the source holds `<script src`,
   `href="http`, `url(http` or `@import`.
3. Compute the SHA-256 of the file you were given and compare it with the one
   the regression suite prints first for the file it tested.

## Boundaries

- Not accredited for classified processing. Do not enter classified
  information.
- The outcome and tier are indications. DCSA decides FOCI and mitigation
  [S03 §117.11(c)(1); S05 Encl. 3 para 3.d(3)].
- An offline copy does not update itself. Take a Full backup before moving to a
  new version, then import it and check the records.
