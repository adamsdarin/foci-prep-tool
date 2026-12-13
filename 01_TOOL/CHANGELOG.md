# Changelog

## v0.1.0 (unreleased)

First version, built in twelve slices (S1 to S12). Nothing is released or
published yet; this describes what the build contains.

**What it is.** One offline HTML file for preparing a foreign ownership,
control or influence review. You record an entity's baseline structure, then
build scenarios of proposed real-world changes. For each scenario the tool
re-evaluates the SF 328 questions against the baseline, lists the factors that
remain, classifies the outcome, gives the likely mitigation instrument tier as
an indication only, and flags reporting duties for a cleared entity. It is a
drafting aid; DCSA decides.

**Slices.**

- **S1 Skeleton.** The page with its Content-Security-Policy and disclaimer, the
  dashboard, creating, opening and deleting an entity, browser storage
  (IndexedDB, with a `localStorage` fallback), `build_release.py`, the test
  harness.
- **S2 Rules.** The rule framework (errors, warnings, notes; reviewed warnings
  with a note), the entity profile step, the statements and disclaimer, and the
  generated rule catalog in `02_DOCS`.
- **S3 to S5 Baseline.** The nine levers as steps (ownership, board and rights,
  management, corporate structure, organization, debt, foreign revenue,
  contracts and agreements, other factors), the completeness confirmations, and
  the derivation of each SF 328 item. An item that depends on an unconfirmed
  area is shown as Undetermined, never as No.
- **S6 Scenarios.** A scenario is a list of the user's own changes applied to a
  copy of the baseline; the diff against the baseline; the remaining
  117.11(b) factors.
- **S7 Substance check.** Eight questions about facts, answered for every
  scenario, tied to the version they were answered against, so a later edit
  makes them stale. A stale or unconfirmed check counts as not answered.
- **S8 Results.** The outcome class, the tier indication, the result page,
  side-by-side compare, and print views. The tool does not suggest changes.
- **S9 Reporting.** Reporting warnings for a cleared entity and eligibility
  notes for an uncleared one.
- **S10 Adoption and export.** Adopting a scenario needs an adoption date, an
  attestation with name and title, no open errors and a current substance check;
  the adopted scenario is frozen and read-only (reopening it as a draft clears
  the adoption); the JSON export reads only the frozen snapshot and maps to the
  SF 328 tool's record.
- **S11 Backup and escaping.** Full backup and restore with a record count and
  SHA-256 (refused on mismatch before anything is shown; files over 20 MB are
  refused unread), the escaping sweep, and "start next baseline" from an adopted
  scenario.
- **S12 Verification and demo.** The headless-browser smoke test
  (`browser_smoke.js`), the no-network walk-through, the demo build, the script
  syntax check, the CI workflow (written, not pushed), this file and
  `RUN_TESTS.md`, the user manual and the security fact sheet.

**Safeguards.** The substance check, the required result statements, and
export gating (Adopted, adoption date, attestation) are product safeguards and
are tested.

**Known limits.** Data is stored in the browser unencrypted (a filled SF 328 is
CUI; see `SECURITY.md`). The tool is not accredited for classified processing.
The SF 328 tool's importer for the JSON export is not built. The rule catalog is
generated from the build and must be read against the sources.
