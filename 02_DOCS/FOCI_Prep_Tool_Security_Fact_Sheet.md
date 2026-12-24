# FOCI Prep Tool: security fact sheet

FOCI Prep Tool v0.1.1.

An offline, single-user drafting aid for working out how changes to an
entity's structure would affect the answers on the SF 328, *Certificate
Pertaining to Foreign Interests* (REV. 7/2026). One HTML file carries its own
JavaScript. It has no server, account, telemetry, remote data store or network
request, and the page's Content-Security-Policy makes the browser block fetches
and resource loads if the code ever tried. (A CSP does not govern top-level
navigation; the script policy below is what keeps injected script from running
at all.) It embeds no PDF library and no copy of the form.

## What it is

- **One offline HTML file**, one inline script block, no third-party code. No
  remote fonts, scripts or images. Citations are plain text, never links.
- **No dynamic code.** No `eval`, `new Function`, string timers, `import()`,
  service worker, or network API (`fetch`, `XMLHttpRequest`, `WebSocket`,
  `sendBeacon`, `EventSource`, `importScripts`).
- **Escaping.** Every value placed into generated HTML goes through `esc()`,
  whatever its type: text, numbers, ids, attribute values and anything read from
  a snapshot, a backup or storage. Dialogs set `textContent`; buttons use
  `data-act` attributes with delegated listeners. The page has no inline event
  handler attribute anywhere, in the source or in generated HTML.
- **Printing** uses the browser's own print function and a print stylesheet.

## Content-Security-Policy

Pinned in `01_TOOL/build_release.py` as `PINNED_CSP`, a template with one slot:
the source's CSP meta tag must equal it, and the build writes the SHA-256 of the
page's one script block over the slot (`@@SCRIPT_HASH@@`):

```
default-src 'none'; script-src 'sha256-@@SCRIPT_HASH@@'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'
```

- **Scripts run only by hash.** `script-src` names the SHA-256 of the single
  inline script block and nothing else; there is no `'unsafe-inline'` for
  scripts, so markup injected into the page cannot run an inline event handler
  or a new script block. `build_release.py --check` recomputes the hash from the
  script in the committed release and fails if the CSP does not carry it. There
  is no `'unsafe-eval'`.
- **The demo build** carries a second inline script (the fictitious seed), so
  its CSP names that script's hash after the application's own.
- **Fetches and resource loads** are blocked by `default-src 'none'` and
  `connect-src 'none'`. `form-action` and `base-uri` are `'none'` too.
- `style-src 'unsafe-inline'` remains because the page uses style attributes.
  Markup that escaping failed to neutralize could therefore restyle the page,
  for example to hide a statement, though it could load nothing (`img-src` is
  `data:` and `blob:` only, `font-src` `data:`, `connect-src` `'none'`).
  Escaping is the control for that.
- A CSP does not stop top-level navigation (for example, assigning
  `location`). That is why script injection is blocked at the source, above.

## Storage and recovery

Records are stored in the browser's IndexedDB (database `foci_prep_tool`,
store `records`), in the browser profile that opened the file. If IndexedDB is
unavailable, records fall back to `localStorage`, and **Settings → About** says
so. The theme setting is in `localStorage`.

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
- **Frozen snapshots are checked, not trusted, and never rewritten.** The
  snapshot of an adopted scenario is saved once, at adoption, and every later
  save writes it back exactly as it was read. Whenever a record is read or a
  backup is imported, a copy is checked in memory: answers must be from the
  allowed set, numbers finite, lists of the expected shape, and the outcome's
  definition and Negated sentence are the tool's own text; everything the page
  shows or exports comes from that checked copy only. A snapshot that fails (or
  that a later release made, which carries a higher version number) is kept in
  storage untouched, shown as unreadable with the reason, never displayed or
  exported, and discarded only if you choose **Reopen as draft**. A backup file
  holding one is not imported. At export, the ten answers are re-derived from
  the snapshot's own state, and the export is refused if the answers, or the
  rules and rows behind them, differ.
- **Full backup and an unreadable snapshot.** A backup writes each snapshot
  exactly as stored. If this release cannot read one, the tool says so and
  offers a full backup (which this release will not import, and a release that
  reads those snapshots will), a backup without those records (which it will
  import, and which changes nothing in storage), or cancel.
- **Merge.** A record newer in the backup replaces yours; one the same age or
  older is left alone.
- **Scenario export** (format `foci-prep-sf328-handoff`, version 1) carries a
  SHA-256 of its payload, which the SF 328 tool's importer is to recompute and
  check before showing anything. The export is written only when you press the
  button, only for an adopted scenario with an adoption date and attestation,
  and it reads only the frozen snapshot.
- The hash detects damage only. Anyone who edits a file can recompute it, so it
  does not detect a deliberate edit and does not authenticate who made the file.

## Inputs and outputs

- **In:** what the operator types, and backup files the operator chooses.
- **Out:** backups, exports and the printed report, each only when the
  operator presses its button.

## What the tests cover

The regression suite (jsdom with fake-indexeddb, driving the built file) and
the browser smoke test cover fifteen areas (DESIGN.md section 14):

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
| T13 | Hostile text typed into text fields renders as text on every view |
| T14 | No network: recorders on `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` see zero calls in a full walk-through; in a real browser a page `fetch` is blocked by the CSP and there are no load errors or console errors |
| T15 | Workflow pins: every action in the CI workflow is named by a full commit SHA, with its tag in a comment |

A passing run establishes tested behaviour. It is not a security assessment of
every browser, input file or set of facts.

## How to verify a release

The release `FOCI_Prep_Tool_vX.Y.Z.HTM` is built from one source,
`01_TOOL/src/foci_app.html`, and the build is reproducible byte for byte.

1. Run `python 01_TOOL/build_release.py --check`. It rebuilds the release in
   memory and fails if the committed file differs from its source.
2. The build also fails if the version in the source disagrees with the
   `<title>` or header label, if the CSP differs from `PINNED_CSP` (or, in the
   release, does not carry the SHA-256 of its script block), if there is
   more than one script block, or if the source holds `<script src`,
   `href="http`, `url(http` or `@import`.
3. Compute the SHA-256 of the file you were given and compare it with the one
   that check prints.
4. `gh attestation verify FOCI_Prep_Tool_vX.Y.Z.HTM --repo adamsdarin/foci-prep-tool`
   shows which commit and workflow run packaged the file.

`VERIFY.md` in the repository gives every step.

## Boundaries

- Not accredited for classified processing. Do not enter classified
  information.
- The outcome and tier are indications. DCSA decides FOCI and mitigation
  [S03 §117.11(c)(1); S05 Encl. 3 para 3.d(3)].
- An offline copy does not update itself. Take a Full backup before moving to a
  new version, then import it and check the records.
