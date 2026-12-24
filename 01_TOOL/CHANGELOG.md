# Changelog

## v0.1.1

A packaging release. The application is unchanged from v0.1.0 except for the
version it shows: no rule, wording, calculation or record format differs, and
v0.1.0 backups import as before.

- **Verifiable release.** Releases are now cut by a workflow
  (`.github/workflows/release.yml`) that repeats every check, attaches
  `SHA256SUMS.txt`, and signs a build-provenance attestation for the release and
  the demo. New `VERIFY.md` says how to check a download.
- **Live demo.** The same workflow serves the demo build, byte for byte, at
  <https://adamsdarin.github.io/foci-prep-tool/>.
- **Packaging check.** `01_TOOL/package_release.py` stages a release the same way
  locally, in CI and in the release workflow, and refuses a tag, document or demo
  that does not belong to the build.
- **Documents.** The README no longer says the tool is in design. `SETUP.md`
  describes how a release is made.

## v0.1.0 (released 2026-12-13)

First version, built in twelve slices (S1 to S12), released on 2026-12-13.
This describes what the build contains.

OD-7 re-check (2026-12-13): the rule list was checked against DCSA's FOCI web
pages; no rule changed, and the About note now states what was read and what was
not.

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

**Fixes after the independent review (2026-12-13), batch 1.**

- **Script injection through a crafted backup (B-1, Blocker).** Every value put
  into generated HTML is now escaped whatever its type (the factor number in
  the factors table, the baseline evaluation and the result and print views was
  not). The frozen snapshot of an adopted scenario is rebuilt from a schema on
  every read and every backup import: answers from the allowed set, finite
  numbers, lists of the expected shape, unknown keys dropped, the outcome text
  the tool's own; a snapshot that fails is refused with a named reason, and a
  backup holding one is not imported. The Content-Security-Policy no longer
  allows `'unsafe-inline'` for scripts: `script-src` names the SHA-256 of the
  one script block, which `build_release.py` computes and writes into the CSP
  (the demo adds its seed script's hash) and `--check` verifies. The browser
  smoke test now injects markup with inline handlers and a crafted backup.
- **Class labels carry their definition everywhere (M-5).** The scenario list
  (with the three statements, compact), the Compare view and the export dialog
  show each outcome class with its definition, and Negated with its sentence.
- **Wrong document number (M-7).** The agency glossary cited DoDM 5220.22
  Volume 2; source S05 is DoDM 5220.32 Volume 2. Corrected in the tool and the
  manual.
- **Export re-derives the answers (m-1).** The ten items are re-derived from
  the snapshot's own state at export; an export whose snapshot disagrees is
  refused, naming the item.
- **No throw on an unknown answer or a short factors list (m-2).** Lookups fall
  back instead of failing, and the snapshot check above refuses such a file.
- **Documentation corrected (m-4).** The hash is a damage check only, not
  authenticity; the CSP blocks fetches and resource loads (and, by hash, script),
  not "every request"; T13 covers text fields; there is no layout setting; a
  "reflected" Yes does not mean the exported answers change.
- **Baseline evaluation shows reviewed warnings as reviewed (N-2).** Scenario
  warnings cannot be marked reviewed, and the manual now says why (N-3). The
  Q7-02 message says Question 5 reads the same revenue (N-5). A next baseline
  from a snapshot of another form edition shows a note (N-6).

**Design amendments after the review (2026-12-13), batch 2.** Built to
`docs/DESIGN.md` and `docs/design/rules.md` as amended (owner decisions OD-13,
OD-14, OD-15; interpretation I-10). The tool now has 104 rules (25 errors, 28
warnings, 51 notes).

- **A director appointed by a foreign person makes Question 4 Yes (M-2, OD-13).**
  New derivation Q4-D7. The requirement for a matching right stays as the
  Q4-01 warning (narrowed to its remaining role, including officers and other
  management positions). New people fields `reportsToCountry` and
  `appointedByCountry` and the warning Q4-03 for a blank party or country. The
  export adds a control row for an appointment-only Question 4 Yes, and the
  reporting-line row now carries the party's country (m-5). Rows saved before
  these fields existed gain them blank, on load and on backup restore.
- **The record wins over a No answer (M-1, OD-14).** A substance-check No that
  the recorded structure contradicts (SC-1, SC-2, SC-4, SC-6, SC-8) counts as
  Yes for the outcome, so the scenario cannot be Negated, and the new error
  SC-10 blocks adoption. The page shows the message and the rows beside the
  answer. SC-3, SC-5 and SC-7 have no test.
- **A right on exercise (N-4, OD-15, I-10).** New derivation Q1-D4: a foreign
  owner's right that would reach 5% or more on exercise, alone or added to
  same-country or affiliated holdings, makes Question 1 Yes. A right described
  with no percentage on exercise makes Question 1 Undetermined. Q1-03 is
  narrowed to debts, SC-08 counts the percentage fields, and the export adds a
  Question 1 explanation when Q1-D4 is the only reason.
- **Blank owner country (M-3).** Question 1 is Undetermined when a blank
  country could bring a same-country total to 5% or more; new warning Q1-05
  asks for every blank owner country.
- **SC-06 (M-4)** is reflected only by a person who takes direction from a
  foreign person or a manager who holds a position with one.
- **100% check (M-6).** DATA-03 adds only direct holdings (owners not marked
  indirect, foreign Immediate parents), so a two-tier chain no longer trips it.
  New warning DATA-06 for a parent and an owner row with different voting
  figures (N-7).
- **Adoption date (m-3).** DATA-02 and the export refuse an adoption date
  earlier than the baseline date.
- **Smaller.** Q4-D6 is retitled to match its trigger (N-1). Holdings in the
  export carry the affiliate's own country (N-9). The demo seed normalizes its
  record before adopting, so its frozen baseline does not change afterwards.
- **Baseline "as of" date input.** The entity profile now has the date field (id `baselineAsOf`), so a first baseline can record its date.

**Design amendments after the re-check (2026-12-13), batch 3.** Built to
`docs/DESIGN.md` and `docs/design/rules.md` as amended (owner decisions OD-16,
OD-17, OD-18). The tool now has 106 rules (26 errors, 28 warnings, 52 notes).

- **Appointment to any management position (OD-16, R-10).** Q4-D7 now covers a
  director, committee member, officer, manager, SMO, FSO, ITPSO or other key
  management person whom a foreign person can appoint or remove, not only a
  director. A non-director gives the "other control" tier fact, not board
  representation. Q4-01 and Q4-03 follow, and the export control row names the
  position. The field is labelled and explained as present power ("A foreign
  person can appoint or remove this person now"), and its name and country
  fields say who holds the power.
- **SC-3 has a record test (OD-17, R-8).** An observer who has a position with
  or representation of a foreign person, a foreign power to appoint or remove
  the observer, or a reporting line to a foreign person recorded contradicts an
  SC-3 No; SC-10 covers it. `contradicted` is null only for SC-5 and SC-7.
- **A snapshot this release cannot read is never rewritten or erased (OD-18,
  R-1).** Every save writes the frozen snapshot exactly as read. Readers use a
  checked copy built in memory. An unreadable snapshot (including one with a
  higher `version`) stays in storage; the scenario list, result, compare and
  print views and the export dialog say that it cannot be read and why, and show
  no class or tier from it; export and "Start next baseline" are refused;
  Reopen as draft is the only way to discard it. A full backup writes snapshots
  as stored and, when one is unreadable, offers a full backup, a backup without
  those records, or cancel. Import still refuses a file holding one.
- **Placeholder country text is read as blank (R-2).** "Unknown", "TBD", "N/A",
  "None", "Various", "Multiple", "Other" and "Foreign" (any case) behave exactly
  as a blank country or citizenship; new note DATA-07 names each one.
- **Baseline hash (R-3).** The hash is taken over a canonical form that leaves
  out blank members, so a field added later with a blank default does not raise
  ADP-04. Records adopted by earlier unreleased builds may show ADP-04 once.
- **Export re-derivation (R-4, R-5).** The comparison uses rule IDs and finding
  keys, not message text; snapshot reasons carry their key. The export's
  substance check carries `contradicted`.
- **Labels (R-6).** "% held in total after exercise", with a hint that it is the
  total, not the increase.
- **Baseline date (R-9).** New error ADP-06: adoption and export need the
  baseline "as of" date. DATA-02 flags a baseline date after today on its own
  field and holds back the adoption-date comparison while it does.
- **CI (m-6).** The workflow's actions are pinned by full commit SHA with the
  tag in a trailing comment. The workflow is still not pushed.
- **Import replace (OD-18).** Replacing a stored record that holds an unreadable snapshot names it and needs a second confirmation.
- **Confirmations and R-9 (b).** Confirmations whose OK destroys data (delete entity, delete scenario, reopen an adopted scenario, replace import, replace and lose snapshot) now focus Cancel; when the baseline date is after today, the adoption-date comparison is held back in the export refusals so only the baseline date is flagged.
- **Smoke test.** The crafted-backup fixture now has a baseline date, which
  adoption requires.

**Safeguards.** The substance check, the required result statements, and
export gating (Adopted, adoption date, attestation) are product safeguards and
are tested.

**Known limits.** Data is stored in the browser unencrypted (a filled SF 328 is
CUI; see `SECURITY.md`). The tool is not accredited for classified processing.
The SF 328 tool's importer for the JSON export is not built. The rule catalog is
generated from the build and must be read against the sources.
