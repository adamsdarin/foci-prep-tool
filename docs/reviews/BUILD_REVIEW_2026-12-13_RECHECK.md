# Build review re-check: FOCI Prep Tool v0.1.0

Re-check of `docs/reviews/BUILD_REVIEW_2026-12-13.md` against commit 3f866b9 on local branch `build/v1`. The fixes were made by others. The reviewer wrote none of the code, design or tests checked here.

Line numbers refer to 3f866b9:
- `foci_app.html` means `01_TOOL/src/foci_app.html`.
- `rules.md` means `docs/design/rules.md`.

All probe data is fictitious (Ruritania, Freedonia, "Example" names). This report does not reproduce any attack payload.

## Verdict

**Not yet ready for Gate 2, with one condition left.**

- The Blocker (B-1) is closed. I confirmed this in Chrome under the shipped hash-based CSP, for the release and the demo.
- Six of the seven Majors are closed.
- M-2 is partly closed. A governing-body member appointed by a foreign person now makes Q4 Yes. An officer, manager or committee member appointed by a foreign person still gives **Negated** and an export with Q4 No, with only a Warning shown. The SF 328's Q4 names those positions in the same clause ("governing body or other management positions", `docs/research/sf328.md`:29).
- The owner has this question open as DQ-4. The architect recommends yes.

**Gate 2 condition.** The owner decides DQ-4, and either:
- the decision is built and re-tested; or
- the owner explicitly accepts the gap. In that case I recommend the interim block described under M-2 below.

**Also before any push:** pin the CI actions (m-6, open and already on the HANDOFF list).

**Can follow before the first release:** the two new Minors, R-1 and R-2. They do not block Gate 2.

| | Blocker | Major | Minor | Note |
|---|---|---|---|---|
| Original findings closed | 1 | 6 | 5 | 8 |
| Original findings open or partly closed | 0 | 1 (M-2, partly) | 1 (m-6, open) | 1 (N-3, partly) |
| New findings (R-1 to R-10) | 0 | 0 | 2 | 8 |

## What I ran

**Suite and build scripts**
- `npm test`: 1885 pass, 0 fail.
- `build_release.py --check` reported OK, with release sha256 `4e8149bd…6dbd26`. The script now re-derives the script hash from the committed release.
- `make_demo.py --check`, `make_rule_catalog.py --check` and `check_scripts.py` pass.
- `git status` is clean.

**Rule table against the build.** I dumped the rules from the build and compared them with `rules.md`:
- 104 rules in each, with 0 differences in text.
- Every source ID cited is defined in `docs/research/foci_sources.md`.
- Eight rules cite no S-source. Seven are labelled "Tool data check": DATA-01, DATA-02, DATA-03, DATA-06, Q7-03, ADP-03 and ADP-04. TIER-11 cites `lever_map.md` and `foci_sources.md` G6.
- Each of the eight says what it rests on.

**jsdom probes on the built release.** I re-ran P0 to P14 from the first review, plus new cases:
- each record test (SC-1, SC-2, SC-4, SC-6 and SC-8);
- the Q1-D4 aggregate and the Q1-D4 duplicate reason;
- blank and placeholder countries;
- DATA-03 chains;
- a foreign board observer;
- officer and committee appointments;
- persistence of a refused snapshot;
- 17 hostile row, scenario, operation and dismissed-key ids, imported and rendered.

**Cross-build probe.** I adopted and exported a rich fixture and the demo record in the 40eff29 build and in the 3f866b9 build. I then imported each backup into the 3f866b9 build, rendered it and exported it.

**Chrome probe (headless Chrome, file URL, real CSP), run on the release and on the demo.** It covered:
- boot;
- a walk of every view, recording any `securitypolicyviolation` event;
- the print view and the export and adopt dialogs;
- injected inline handlers, a `javascript:` link and a created script element;
- the P1 crafted backup;
- a schema-valid backup with markup in every free-text string of the record and of the frozen snapshot.

The Chrome profile was a temporary folder, deleted after each run. Nothing was written to the repository except this file.

## Status of the original findings

| ID | Sev | Status | Evidence |
|---|---|---|---|
| B-1 | Blocker | **Closed** | **Chrome, release and demo:** the P1 crafted backup (markup in a snapshot factor number) is refused whole at import, with a named reason. The schema-valid hostile backup imports, keeps its snapshot, and renders on the list, editor, result, compare, print view and export dialog with 0 injected elements and 0 handler attributes. The markup shows as text. Injected inline handlers, a `javascript:` link and a created script element did not run: Chrome reported `script-src-attr` and `script-src-elem` violations and the page flag stayed 0.<br>**jsdom:** 17 hostile ids and keys import and render with 0 injected elements.<br>**Code:** `esc()` at the former sites; `normalizeSnapshot` and `snapshotProblems` (:470). |
| M-1 | Major | **Closed** | P2 (3% owner, warrant to 20%, SC-8 No): Q1 Yes via Q1-D4, SC-10 Error, adoption refused. P2b (1%, right to 3%, SC-8 No): SC-8 contradicted, adoption refused. Each other record test (SC-1 side letter, SC-2 veto, SC-4 nominee, SC-6 reporting line, SC-8 convertible debt) contradicts a No and refuses adoption. A scenario that removes the row lets Negated stand, which is correct. |
| M-2 | Major | **Partly** | **Closed for directors:** P4 gives Q4 Yes through Q4-D7, tier T3 (to T4 when seats are blank), and the export carries a controls row "Appointed a member of the governing body".<br>**Open for officers, managers and committee members:** see the M-2 residual below. |
| M-3 | Major | **Closed** (blank) | P13 (blank country 3% plus Ruritania 3%): Q1 Undetermined with a cause, plus Q1-05 and LEV-02. P13b (blank alone at 3%): No, plus Q1-05. P13c (foreign-controlled owner with blank controller country): Undetermined, plus DATA-04. Text placeholders still slip through: see R-2. |
| M-4 | Major | **Closed** | P6: SC-6 Yes where only an observer has `foreignRole` raises SC-06 (Error) and adoption is refused. P7: `reportsToForeign` with no role makes SC-6 No contradicted, and Q3 and Q8 are Undetermined. |
| M-5 | Major | **Closed** | The scenario list (:2572), the compare cell (:2783) and the export dialog's Outcome row (:2871) carry the label, definition and Negated line. In a probe, all three views held the label, the definition text, "It is not a finding that the entity is free of FOCI" and the DCSA statement. |
| M-6 | Major | **Closed** | An Immediate parent at 100 plus an Ultimate parent at 100 gives no DATA-03. Two Immediate parents at 60 give DATA-03 at 120%. An indirect owner is not added. The remaining edge is in R-9. |
| M-7 | Major | **Closed** | `AGENCY_GLOSSARY` and user manual :64 say "DoDM 5220.32 Volume 2". |
| m-1 | Minor | **Closed** | P5: after the frozen state is edited, export is refused (Q1 and Q4 do not match the re-derivation). P5b: a consistent forgery still exports. A checksum cannot stop that, and SECURITY.md :81 now says so. |
| m-2 | Minor | **Closed** | P12: a stored diff with an unknown answer does not crash. The scenario shows the refused-snapshot banner and export refuses with the reason. |
| m-3 | Minor | **Closed** | P10: 1900-01-01 against `asOf` 2026-01-15 is refused (DATA-02). P10b: a date equal to `asOf` is accepted. With a blank `asOf`, any past date is still accepted (by design, T11): see R-9. |
| m-4 | Minor | **Closed** | All five overstatements are gone:<br>1. The hash "detects damage only" (fact sheet :91, SECURITY.md :81).<br>2. T13 now says "typed into text fields" (fact sheet T13 row).<br>3. There is no "layout".<br>4. The navigation caveat is stated (fact sheet :10-11 and :49-50, SECURITY.md :50).<br>5. Manual §6 no longer says the exported answers agree with a Yes. |
| m-5 | Minor | **Closed** | Q4-03 (:970-973) warns when the party or country is blank. The controls rows take citizenship from `reportsToCountry` and `appointedByCountry` (:2237, :2240). |
| m-6 | Minor | **Open** | `.github/workflows/verify.yml` :36, :38 and :42 still use `@v7` tags. HANDOFF lists the pin as "before Gate 2". |
| N-1 | Note | Closed | The Q4-D6 title now says "A person who takes direction from…". |
| N-2 | Note | Closed | The baseline evaluation shows reviewed warnings as reviewed, with the note (manual :189-190). |
| N-3 | Note | **Partly** | The choice not to add a scenario-level control is recorded in the user manual (:190-195) and the CHANGELOG. DESIGN §15.1 (:546) says that "section 4 must record that choice", but §4 (:204) still says only "can be marked reviewed with a note". This is a documentation gap. |
| N-4 | Note | Closed | Settled by OD-15: Q1-D4, with `explain['1']` in the export (P9). |
| N-5 | Note | Closed | The Q7-02 message names Question 5. |
| N-6 | Note | Closed | `nextBaselineRecord` adds an edition note when the edition differs. With the same edition, the probe showed no note. |
| N-7 | Note | Closed | DATA-06 fires (P14: 70 against 60). |
| N-8 | Note | Closed | `DEFERRED_COVERAGE` is empty (foci_regression.js :530). |
| N-9 | Note | Closed | Holdings rows carry the affiliate's own country (DESIGN §10.3). |

## Open: the M-2 residual (Major)

| Field | Detail |
|---|---|
| Location | foci_app.html:946-949 (Q4-D7 filters `hasRole(p,'director')`); :950 (Q4-01, Warning); :1227-1235 (`SC_RECORD` has no test for an appointment); foci_regression.js :1371-1373 (the negative cases that pin the gap) |
| Evidence | P4b: a U.S. officer with `appointedByForeign`, the foreign owner removed, every SC No. Result: **Negated**, tier T0, adopted, export Q4 No. The only finding is Q4-01 (Warning). A committee member or manager gives the same result. |
| Violates | S01 Q4: "…to control the election, appointment, or tenure of members of your organization's governing body **or other management positions**…" (`sf328.md`:29). Also the Negated safeguard: a recorded foreign appointment power sits alongside a "Negated" result and an all-No export. |
| Fix | **The owner decides DQ-4** (DESIGN :625). The architect recommends yes, and I agree: the form's wording names these positions, and a Yes cannot understate.<br>**If the decision is yes:** widen Q4-D7 to the management roles, widen Q4-03 with it, and replace the three negative cases with positive ones.<br>**Whatever the decision:** consider making a foreign appointment of any management role a record test. For example, SC-4 "seats or offices held for a foreign person" would be contradicted by `appointedByForeign` on any role but observer. A No then cannot clear it, and no item answer changes. |

## New findings, most severe first

| ID | Severity | Area | Location | Evidence and failure scenario | Violates | Fix |
|---|---|---|---|---|---|---|
| R-1 | Minor | Storage: frozen snapshot | foci_app.html:312-316 (`normalizeScenario` sets `snapshot=null` on refusal); :354-355 (`touch` then `saveNow` writes the normalized record) | **Probe:** I stored an adopted record whose snapshot had one value outside the schema (an outcome class from a hypothetical later release). Opening it left storage intact. **After one unrelated edit (the operating name) and the automatic save, the stored snapshot was `null`**, while the scenario stayed "adopted" with `snapshotRefused` set.<br>**Failure:** a user keeps two releases of the HTM in one browser profile. Or a later schema tightens, or `normalizeSnapshot` has a bug that refuses a genuine snapshot. The next save permanently erases the only frozen record of the adoption (the answers and evaluation it was adopted on). Every later backup lacks it.<br>**Same path, wider:** a snapshot that normalizes successfully is also written back rebuilt, so any field unknown to this release is stripped on save. | DESIGN §2.7 (:139) "frozen; export reads only this"; the reason for normalizing (B-1) was to protect rendering, not to rewrite storage | Keep the stored snapshot as it was: carry the raw value through save untouched, and use the normalized copy only in memory. Alternatively, refuse to save a record while any snapshot is refused, and say why. Add a record or snapshot version, so an older release can tell a newer record and leave it alone. Add a test: refused on read, then edit and save, then the raw snapshot is still in storage. |
| R-2 | Minor | Engine: Undetermined | foci_app.html:221 (`normCountry`); :823 (`blankCountry`) | **Probe:** an owner at 3% with country text "Unknown", "TBD", "N/A", "Various" or "Foreign", plus a Ruritania owner at 3%, gives **Q1 No** with no Q1 or DATA warning. Only an empty value, "?" or "-" counts as blank and gives Undetermined with Q1-05.<br>**Failure:** the baseline has a Ruritania fund at 10%. The scenario cuts it to 3% and keeps a 3% holder whose country was typed as "Unknown". With every SC No, the result is Negated and the export carries Q1 No. If that holder is Ruritanian, the same-country total is 6% (S01 Instructions Q1 item (5)). | DESIGN §3.2 (blank inputs make the item Undetermined), as applied for M-3 | Treat common placeholder words as blank in `normCountry` (unknown, tbd, n/a, na, none, various, other, foreign). Alternatively, offer an explicit "Unknown" choice that maps to blank. Add T5 cases. |
| R-3 | Note | Adoption: baseline hash | foci_app.html:1149 (`baselineHashOf`); :711-712 (`ROW_DEFAULTS`, `fillRowDefaults`) | **Cross-build:** every record adopted in 40eff29 and imported into 3f866b9 shows ADP-04 ("the baseline has changed") although nothing changed. The cause is the two new people fields filled with defaults. No released records exist, so this is harmless now. It will recur with every default added after a release. | DESIGN §2.7 (ADP-04 should mean a real edit) | Hash a canonical form that drops default-valued fields, or version the hash and recompute it on migration. Add a cross-version test (an old backup into the new build). |
| R-4 | Note | Export | foci_app.html:2179 (`snapshotItemsRederived` compares reason text) | Export compares each item's reasons with a fresh derivation, including the message text. Any later rewording of a derivation message refuses export of every older adoption whose reasons include it ("the reasons in the snapshot differ"). The comparison fails closed, so this is safe, but users would have to reopen and re-adopt. | Robustness | Compare rule IDs and keys, not message text. |
| R-5 | Note | Export | foci_app.html:2276 | The export's `substanceCheck` block carries each question's answer, note and `reflected`, but not `contradicted`. **Judgment (as asked): acceptable.** SC-10 refuses adoption while a No is contradicted, so a genuine snapshot never holds one. A forger could equally forge a consistent all-No check (m-1, P5b). | DESIGN §10 completeness | Add `contradicted` for the Gate 3 importer. Low priority. |
| R-6 | Note | Input wording | foci_app.html:660 (`pctOnExercise` label "% if the right is exercised"); :819 (`exFig` takes the larger of the present figure and this field) | Q1-D4 reads the field as the total held after exercise. A user may enter the increment instead. **Probe:** a 3% holder with "a warrant for 3% more" entered as 3 gives Q1 No, where the total would be 6%. This cannot reach Negated, because SC-8's record test fires on any filled `pctOnExercise`. A scenario adopted with SC-8 Yes can still export Q1 No. | I-10 as built (DESIGN §3.2) | Label it "% held in total after exercise", with a hint. |
| R-7 | Note | Rule output | foci_app.html:852 (Q1-D4 aggregate) | **Judgment (as asked):** when one owner in a same-country group is already at 5% or more (Q1-D1) and another holds a right, Q1-D4 adds a second reason. The answer is Yes either way. `explain['1']` is filled only when every Q1 reason is Q1-D4, so the export correctly omits the I-10 explanation when a present holding already gives Yes. Harmless. | none | Optional: skip the aggregate when a group member fires Q1-D1. |
| R-8 | Note | Substance check: record tests | foci_app.html:1227-1235; DESIGN §6.1 (SC-3 row) | **Probe:** a Ruritanian observer, with `foreignRole` "Observer for the Ruritania fund", stays after the scenario removes the fund's 10%. With SC-3 and every other SC answered No, the result is **Negated**, adopted and exported with Q3, Q4 and Q8 No. The same happens for a U.S. observer who represents the fund. This follows the design: §6.1 gives SC-3 no test, with reasons (OD-4, G11, OQ-6). The form answers are not wrong here, because an observer without a vote holds no power the form names. | none (design choice) | Put this case to the owner when DQ-6 (confirm the record-test choices) is answered. A test of "observer with non-U.S. citizenship or `foreignRole` filled" would change no item answer, only block Negated on a No. |
| R-9 | Note | Data checks: edges | foci_app.html:576-591 (`adoptionAsOf`, DATA-02); :601 (DATA-03) | (a) With a blank baseline "as of" date, an adoption dated 1900-01-01 is accepted and exports. This is tested as intended (foci_regression.js :4255).<br>(b) A baseline "as of" date in 2099 is not flagged itself. The error appears on the adoption date ("earlier than the baseline date") and points the user at the wrong field.<br>(c) An Ultimate parent at 70% with no Immediate row, plus a direct owner at 60%, raises no DATA-03. | Tool data checks | (a) Require `asOf` before adoption, or warn. (b) Add "the baseline date is after today" to DATA-02. (c) None needed: DATA-03 cannot know the chain. Leave it as it is. |
| R-10 | Note | Rule wording | foci_app.html:679 (field "Appointed by a foreign person"); :946-949 (Q4-D7) | Q4 asks about present power, "whether or not exercised". The checkbox records a past act. A director once appointed by a former foreign owner that has since sold out still gives Q4 Yes. This is an overstatement and cannot reach Negated. | S01 Q4 (present power) | Reword the field or its hint to say that the foreign person holds the power to appoint or remove the member now. |

## The new rules against their citations

| Rule | Source and support | New path to Negated? | Export with wrong answers? | Advice? |
|---|---|---|---|---|
| SC-10 (Error) and the §6.1 record tests | OD-14 ("the record wins"), a product safeguard, and the S01 penalty notice on omission. Each test is tied to data that itself shows the fact asked about, and §6.1 states why. SC-3, SC-5 and SC-7 have no test, with reasons stated. I probed all five tests: each contradicts a No and refuses adoption, and removing the row in the scenario lets the No stand. | No. It only adds blocks. Gaps remain where no test exists (M-2 residual, R-8). | No | No. The message names the rows and the effect ("counts as Yes … adoption is blocked while the answer and the record disagree"). It does not say which answer to give or which row to remove. |
| Q4-D7 (derivation) | S01 Q4 "…control the election, appointment, or tenure of members of your organization's governing body…" (`sf328.md`:29). Directly supported for the governing body, which is OD-13's scope. | No. It only adds Yes. | Can overstate on a past appointment (R-10). | No |
| Q1-D4 (derivation) | S01 Q1 "subscribe to" (`sf328.md`:26), read through I-10. I-10 is labelled the tool's own reading and approved by the owner (OD-15). Instructions Q1 item (2) asks for "special convertible rights", which is consistent. The export's `explain['1']` states the reading (P9). | No | Overstates only under a narrower reading, and says so. Can understate when the increment is entered (R-6). | No |
| Q1-05 (Warning) | S01 Instructions Q1 items (4) and (5) (`sf328.md`:52). Supported. | No | Gap for placeholder text (R-2) | No |
| Q4-03 (Warning) | S01 Instructions Q4: identify each person who holds the power (`sf328.md`:58). Supported, and scoped like Q4-D7. | No | No | No |
| DATA-02, DATA-03, DATA-06 | Labelled "Tool data check". The reasoning is sound. DATA-03 now adds direct holdings only, which matches DESIGN §2.3. | No | No (edges in R-9) | No |

The three ambiguities named in the task packet are judged in R-7 (duplicate Q1-D4 reason), R-3 (people defaults change the baseline hash) and R-5 (no `contradicted` in the export). None blocks Gate 2.

## Regression checks

**Hash-based CSP.**
- **Release.** One script block. Its SHA-256 equals the `script-src` hash, and `build_release.py --check` re-derives it.
- **Demo.** Two blocks, with both hashes in `script-src`. The seed ran under the real CSP (1 record, 2 scenarios, 1 adopted, demo banner shown).
- **Walk.** In Chrome I walked every baseline step, the scenario list, the editor and result tabs, compare, the print view (`printScenario`, 13,877 characters in the print area), the export and adopt dialogs, and Settings. There were 0 CSP violations and 0 console errors before the injection tests. Five or six elements carry style attributes, so `style-src 'unsafe-inline'` is still needed.
- **Residual.** Injected markup could restyle the page, for example to hide a statement, but could load nothing (`img-src data: blob:`, `font-src data:`, `connect-src 'none'`). Escaping is the control. The fact sheet gives the reason `style-src` stays (:48) but not this consequence. Worth one sentence there; this is not a new finding.

**Snapshot normalization.**
- **No false refusal of a genuine backup.** Backups of a rich fixture and of the demo record from both builds import into 3f866b9, keep their snapshots, render and export. The only side effect is the spurious ADP-04 (R-3).
- **Hostile text.** Schema-valid hostile text in the snapshot is kept, and it renders as text.
- **Defect found.** The handling of a refused snapshot erases the stored copy on the next save (R-1).

## What the tests do not cover

- **The M-2 residual is pinned.** foci_regression.js :1371-1373 asserts that Q4-D7 does not fire for an officer, manager, committee member or observer. The suite stays green while the M-2 residual is open.
- **R-1:** no test that a refused snapshot survives an edit and a save.
- **R-2:** no test of placeholder country text.
- **R-3:** no cross-version test, where a backup from an earlier build is imported, checked for ADP-04 and exported. My cross-build probe is the only coverage.
- **R-8:** no case of a foreign observer with SC-3 No.
- **Browser coverage.** `browser_smoke.js` checks the hash CSP, one injected handler and the crafted backup. It does not walk the print view, compare or the export dialog under the real CSP, render hostile snapshot text there, or try a `javascript:` link. My Chrome probe did all of these, with no defect.

## Open questions for the owner

1. **DQ-4.** Should a foreign appointment to an officer, manager or other management position make Q4 Yes? I recommend yes, as the architect does. If the answer is no, should a recorded appointment at least block Negated through a record test?
2. **DQ-6 and R-8.** Should a foreign or foreign-representing observer contradict an SC-3 No?
3. **R-1.** When a stored snapshot cannot be read, should the record keep the raw snapshot, or refuse to save?
