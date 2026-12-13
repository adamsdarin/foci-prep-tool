# Build review, closing check: FOCI Prep Tool v0.1.0

This is the closing check of commit 211c31b on local branch `build/v1`, against `BUILD_REVIEW_2026-12-13.md` and `BUILD_REVIEW_2026-12-13_RECHECK.md`. Others made the fixes; the reviewer wrote none of the code, design or tests checked here. The check is kept narrow. It covers the items left open at the re-check, R-1 to R-10, the owner decisions OD-16 to OD-18 and DQ-9, and any regressions.

Line numbers refer to 211c31b: `foci_app.html` is `01_TOOL/src/foci_app.html`. All probe data is fictitious. No attack payload is reproduced here.

## Verdict

**Ready for Gate 2.**
- No Blocker, Major or Minor finding is open.
- Every item open after the re-check is closed except R-7. R-7 was considered and left unchanged by recorded decision, and I agree with that decision.
- No regression and no new path was found to Negated, to a wrong export, or to advice.
- Two new Notes are raised. Neither blocks the gate.
- Gate 2 remains the owner's decision.

**One fact I could not verify offline.** I could not confirm that each pinned action SHA is the commit its tag names. DESIGN §15.2 says a networked lookup was made.

| | Blocker | Major | Minor | Note |
|---|---|---|---|---|
| Closed at this check | 0 | 1 (M-2 residual) | 3 (m-6, R-1, R-2) | 8 (N-3, R-3, R-4, R-5, R-6, R-8, R-9, R-10) |
| Accepted with no change | 0 | 0 | 0 | 1 (R-7) |
| Open | 0 | 0 | 0 | 0 |
| New (F-1, F-2) | 0 | 0 | 0 | 2 |

## What I ran

**Suite and build scripts.**
- `npm test`: 2109 pass, 0 fail.
- `build_release.py --check`: OK, release sha256 `72818758…8db444`.
- `make_demo.py --check`, `make_rule_catalog.py --check` and `check_scripts.py`: pass.
- Rules dumped from the build against `rules.md`: 106 in each, 0 differences in text. The 10 rules with no S-source are each labelled "Tool data check", except TIER-11.

**Re-run probes.**
- P0 to P14 from the first review.
- R-1: an edit-and-save probe, extended into a full check of the OD-18 rules (storage, backup, replace import, Reopen, Delete).
- R-2: the placeholder probe.
- The observer probe (R-8) and the statements probe (M-5).
- 17 hostile ids and keys.
- The canonical-hash probe (R-3).
- Cross-build: genuine backups made in 40eff29, 3f866b9 and 211c31b (a rich fixture and the demo record), each imported into 211c31b.

**Chrome probe.** Headless Chrome, opening the file under its real CSP, run on the release and on the demo. It covered:
- boot, with the demo seed running under the second hash;
- a walk of every view, including the print view and the export and adopt dialogs;
- injected inline handlers, a `javascript:` link and a created script element;
- the P1 crafted backup;
- a schema-valid backup carrying hostile text;
- a stored snapshot from a "later release" with markup in its release field, shown on the list, result, compare, print and export views and in the backup dialog.

Nothing was written to the repository except this file.

## Status

| ID | Sev | Status | Evidence |
|---|---|---|---|
| M-2 residual | Major | **Closed** | P4b: a U.S. officer whom a foreign person can appoint or remove now gives Q4 Yes through Q4-D7. The tier indication is T1, or up to T4 (CTRL). It adopts and exports with Q4 Yes and a controls row naming the position. A committee member gives Q4 Yes. `inMgmt` covers every role except observer. That matches S01's definition of "Management Positions" (`sf328.md`:75), which names FSO, ITPSO and committee members. An observer is excluded, and the SC-3 record test covers that person (OD-17). |
| m-6 | Minor | **Closed** | `verify.yml` pins checkout, setup-node and setup-python by full 40-character SHA, with the tag in a trailing comment (T15). I could not confirm offline that each SHA matches its tag. |
| N-3 | Note | **Closed** | DESIGN §4 (:246) now records that no warning can be marked reviewed from a scenario result, and why. |
| R-1 | Minor | **Closed** | **Unreadable snapshot (version 2):** across open, edit and save, the stored snapshot stays byte-identical (JSON equal) and the scenario stays Adopted.<br>**Readable snapshot with an unknown key:** also kept byte-identical in storage, and read normally.<br>**Refusals:** export and next baseline are refused with the reason.<br>**Reopen:** discards the snapshot and writes an audit entry that names the reason.<br>**Code:** `stripBadRecord` (:283-291) and `normalizeScenario` (:327-331) no longer rebuild the snapshot. Every reader goes through `snapshotCheck` or `frozenOf` (:2128-2136). A search finds no other read of the stored value. |
| R-2 | Minor | **Closed** | "Unknown", "TBD", "N/A", "Various", "Foreign", "?" and "-" beside a 3% Ruritania owner each give Q1 Undetermined, Q1-05 and DATA-07. In foreign-only tables a placeholder still counts as foreign (`isForeignRow` :861), so no row is turned U.S. In mixed lists, `nonUS` (:964) now reads a placeholder as blank, and blank inputs make Q1, Q2, Q3 or Q4 Undetermined (`blankCauses`). That blocks the outcome rather than clearing it. See F-1 for one collision. |
| R-3 | Note | **Closed** | After adoption, adding blank defaults (`''`, `false`, `{}`) to people and entity rows leaves ADP-04 silent. A real edit, unticking a box, or entering "0" makes it fire. Adoptions made in earlier builds show ADP-04 once, as DESIGN 2.7 (:166) states. |
| R-4 | Note | **Closed** | Export compares rule IDs and finding keys, sorted (:2517). Adoptions made in 40eff29 or 3f866b9 cannot export: their reasons have no key, so every derived item is refused. DESIGN 2.7 (:166) records this, and no released snapshot exists. It fails closed. |
| R-5 | Note | **Closed** | The export's substance check carries `contradicted` (:2551). |
| R-6 | Note | **Closed** | The label reads "% held in total after exercise", with a hint that gives the 3%-plus-3% example. |
| R-7 | Note | **Accepted, no change** | DESIGN §15.2 records the decision. It changes no answer and no export, and I agree. |
| R-8 | Note | **Closed** (OD-17) | A Ruritanian observer, or a U.S. observer representing the fund, with SC-3 No: SC-10 fires and adoption is refused. The class is now Reduced, not Negated. P6 shows SC-3 contradicted. |
| R-9 | Note | **Closed** | (a) A blank baseline date refuses adoption (ADP-06) and export. The 1900-01-01 probe is refused.<br>(b) A baseline date of 2099 is reported on its own field (DATA-02), and the adoption-date comparison is held back.<br>(c) No change, as recommended. |
| R-10 | Note | **Closed** | The field and its hint now describe present power ("can appoint or remove this person now"). Q4-D7's wording follows. |

## New findings

| ID | Severity | Area | Location | Evidence and failure scenario | Fix |
|---|---|---|---|---|---|
| F-1 | Note | Input | foci_app.html:221-222 (`PLACEHOLDER_COUNTRY` includes `na`; punctuation is stripped before matching) | "NA", the ISO code for Namibia, normalizes to the same text as "N/A" and is read as blank. A user who enters ISO codes gets Undetermined for that row. DATA-07 says "a placeholder that names no country". This fails closed: it blocks adoption and cannot reach Negated. The suite tests "Namibia" spelled out, not "NA". | Match `n/a` on the raw text before punctuation is stripped, or accept the trade-off and add "write the country name" to DATA-07's message. |
| F-2 | Note | Wording | the replace-import confirmation in `importBackupText` | That message says "this build cannot read". Every other unreadable-snapshot message says "this release". | Use "this release". |

## Judgments asked for

**OD-16 tier mapping (sound).**
- A director gives REP. REP is board representation, the SCA trigger "entitled to representation on the entity's governing board" (`reg_117_foci.md`:53, S03 §117.11(d)(2)(ii)).
- Any other management position gives CTRL. That matches the existing right kinds: "Elect or appoint directors" gives REP, and "Appoint or remove officers or managers" gives CTRL. The same fact therefore gives the same tier whether it is recorded on the person or as a right.
- Probes: a director gives T3, or up to T4. An officer gives T1, or up to T4.
- **One edge, for the owner's awareness.** S01 pairs "governing board and associated committee members". A committee member who is not a director gets CTRL (low T1) rather than REP (T3). That is defensible, because REP needs a board seat. The range still reaches T4, and no answer is understated.

**OD-18 backup choices and replace import (sound and consistent).**
- **Import.** A file holding any snapshot this release cannot read is still refused whole, so the B-1 protection stands.
- **Backup dialog.** In Chrome it offered "Write full backup", "Write backup without these records" and "Cancel":
  - Cancel wrote nothing.
  - "Without" wrote only the readable records, and that file imports.
  - "Full" wrote the unreadable snapshot exactly as stored, and this release refuses to import that file, as the dialog says.
- **Replace import.** A replace over a stored unreadable snapshot asks a second time, with Cancel focused. Cancel left storage byte-identical. Accepting replaced the record.
- **Other confirmations.** Delete, Reopen and Delete-scenario now focus Cancel.
- **The cost.** A user holding only a "full" file and this release cannot restore any record from it. The dialog says so, and OD-18 accepts it.

**DQ-9 (no safety issue).**
- **Effect.** An observer tied to a foreign person by a recorded field can be adopted only with Q4 or Q9 Yes, or after the record changes. This can stop adoption of a scenario whose tied observer is in fact harmless. The owner accepted that.
- **No advice.** The SC-10 and SC-03 messages each state only their own fact and never name an answer or a row to change.

## Regressions and new paths

**Negated.** No new path. Every changed rule only adds a Yes, an Undetermined or a block:
- Q4-D7 is widened;
- SC-3 has a record test;
- a placeholder reads as blank;
- ADP-06 and DATA-02 refuse more.

P0 to P14 give the expected results:
- P2, P2b, P3, P6, P7, SC-1, SC-2, SC-6 and SC-8 are refused.
- P4 and P4b give Q4 Yes.
- P10 is refused.
- P13 is Undetermined.
- P5 is refused.
- P12 is shown as unreadable and refused.

**Export.** Export reads only the checked copy (:2268-2270, :2400). Re-derivation still refuses an edited state (P5). A consistent forgery still exports (P5b), which no checksum can prevent and which SECURITY.md states.

**Escaping and CSP.** On release and demo:
- 0 CSP violations across the full view walk;
- injected handlers, the `javascript:` link and the created script element did not run;
- the crafted backup is refused;
- hostile snapshot text renders as text;
- a hostile `release` value in an unreadable snapshot renders as text in every view and in the backup dialog, with 0 injected elements;
- in jsdom, 17 hostile ids give 0 injected elements.

The fact sheet (:48-50) now states what `style-src 'unsafe-inline'` permits.

**Genuine backups.** Every backup from all three builds imports and renders. Only adoptions from before 211c31b refuse export and show ADP-04 once, as documented (R-3, R-4).

## What the tests do not cover

- **Cross-version imports.** No test covers an older build's backup, whose adoptions must be reopened and adopted again. My cross-build probe is the only coverage, and DESIGN 2.7 documents the behaviour.
- **Unreadable snapshots in a real browser.** `browser_smoke.js` does not render an unreadable snapshot under the real CSP. My Chrome probe did, with no defect.
- **F-1.** The "NA" collision is untested.
