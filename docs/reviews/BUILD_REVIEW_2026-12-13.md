# Independent build review before Gate 2

FOCI Prep Tool, branch `build/v1`, HEAD `40eff29`, working tree clean.
Review date 2026-12-13. Reviewer: the independent reviewer agent (opus). I wrote
none of the code, documents or tests under review.

All names, countries and figures in this report are fictitious ("Ruritania",
"Freedonia", "Example Holdco"). This file contains no personal information,
case narratives or credentials.

## Verdict

**Not ready for Gate 2.** There is one Blocker: a crafted backup file can run
script in the tool's page, and the pinned Content-Security-Policy does not stop
it. There are seven Majors. Four of them let a scenario reach "Negated", or
export an all-No SF 328 draft, while the record itself shows a foreign fact.
Several fixes change approved rules (`docs/design/rules.md`) or DESIGN.md, so
the owner must decide them; see "Open questions". After the fixes, re-run the
suite and the checks and review again.

| Severity | Count |
|---|---|
| Blocker | 1 |
| Major | 7 |
| Minor | 6 |
| Note | 9 |

## What I checked and ran

- **Documents read in full:** DESIGN.md, rules.md, the four files under
  `docs/research/`, `01_TOOL/src/foci_app.html`, SECURITY.md, the security fact
  sheet, the user manual, `verify.yml`, `build_release.py` and HANDOFF.md.
- **sf328-ref (read only):** `blankRecord`, `LISTS`, `REASONS`, `ORG_TYPES` and
  the Q1 to Q5 rules.
- **`npm test`:** PASS 1643, FAIL 0, exit 0 (jsdom 29.1.1, fake-indexeddb
  6.2.5, Node 24).
- **Checks:** `build_release.py --check` (sha256 `26139fd2…00cb`),
  `make_demo.py --check`, `make_rule_catalog.py --check` and `check_scripts.py`
  all pass.
- **Not re-run:** `browser_smoke.js`, because it writes into
  `01_TOOL/.test_out/`, which is outside the one path I may write to.
- **Rule table compared with rules.md:** I compared the rule table as built
  (98 rules, via `dump_rules.js`) with rules.md for titles, reasons and
  references. There are 0 differences.
  - Every source ID cited in a rule reference is defined in
    `foci_sources.md` §1.
  - The six rules with no source ID (DATA-01, DATA-02, DATA-03, Q7-03, ADP-03
    and ADP-04) are labelled "Tool data check" and make no regulatory claim.
- **Probes:** adversarial jsdom probes against the release build, plus one
  headless Chrome page with the exact pinned CSP. The probes and their results
  live in a scratch folder outside the repository. Each finding below describes
  them well enough to reproduce.

## Findings

Findings are ranked most severe first. Line numbers refer to
`01_TOOL/src/foci_app.html` unless another file is named.

| ID | Sev | Area | Location | Evidence | Violates | Recommended fix |
|---|---|---|---|---|---|---|
| B-1 | Blocker | Security: escaping | foci_app.html:2383 (`factorsHtml`, reached from the result page :2442 and print :2480); same pattern at :2191; snapshot check `frozenValid` :1756-1761 | `'<tr data-factor="'+f.n+'">'` is not escaped. For an adopted scenario, `f` comes from the frozen snapshot, which an imported backup supplies. `frozenValid` checks only shapes. A crafted backup (hash and count recomputed) put an element with an event handler on the Result tab and in the print view. In headless Chrome with the pinned CSP, the handler ran, because `script-src 'unsafe-inline'` allows inline handlers. | SECURITY.md:17-19 (in scope: "injection ... including through an imported backup file"); DESIGN §9 ("text set with textContent or esc()"); fact sheet:95 (T13 "on every view") | Escape `f.n` at :2383 and :2191. Normalize the snapshot on load: coerce factor numbers to integers, and restrict class, answer and change values to their known sets. Replace `'unsafe-inline'` in `script-src` with the SHA-256 of the one script block (computed by `build_release.py`; the demo needs both hashes). That blocks every inline handler. Add an imported-snapshot case to T13. |
| M-1 | Major | Safeguard 1: substance check | :1197-1202 (`scConsistency` runs only when the answer is Yes); :1364 (Negated step) | P2: a foreign owner at 3% whose warrant reaches 20% (`contingent` and `pctOnExercise` filled), with SC-8 answered No, is **Negated**, adopts, and exports all No. Only Q1-03 (a warning) shows. P3: a nominee at 3% holding for a named foreign beneficial owner, with SC-4 answered No, is **Negated** with no finding at all. | DESIGN §6 (each question's "must be reflected as" column names the very fields that are filled here); owner safeguard (1) in substance | When the recorded structure already shows what a question asks about (`SC_REFLECT[q]` is true) and the answer is No, raise an Error, or at least block Negated. Needs an owner decision (DESIGN §6 and rules.md change). |
| M-2 | Major | Rules against sources | rules.md:72 (Q4-01, Warning); :865-868; :1239 and :1253-1262 (tier) | P4: a U.S. director with `appointedByForeign` true and every other item No gives **Negated**, tier T0, and adopts. The export carries Q4 No, and only a dismissible warning shows. DESIGN §7.2 (:252) counts this director as REP, but `deriveTier` returns T0 first because no item is Yes, so the REP fact can never take effect. | S01 Q4 ("power, direct or indirect, whether or not exercised, to control the election, appointment, or tenure of members of your organization's governing body"): an appointment made by a foreign person shows that power. I-7 ("whether or not exercised"). | Owner decision: either add a Q4 derivation for `appointedByForeign`, or make Q4-01 an Error that also blocks Negated. |
| M-3 | Major | Engine: Undetermined | :1535-1538 (`blankCauses` Q1); :585 (DATA-05 skips owners); DESIGN §3.2 (:171) | P13: one owner with a blank country at 3% plus a Ruritania owner at 3% gives **Q1 No**, with no cause and no error. If the blank is Ruritania, Q1-D2 makes Q1 Yes. | S01 Instructions Q1 item (5), I-1; the evaluate() contract "a blank input gives Undetermined, never No"; user manual:113-115 ("treated as unknown") | When two or more foreign owners are each under 5% and their sum is 5% or more, a blank owner country makes Q1 Undetermined. Alternatively, extend DATA-05 to owners. DESIGN §3.2 lists needed inputs, so the owner must approve. |
| M-4 | Major | Safeguard 1: reflection | :1206 (SC-06); rules.md:131 | P6: SC-6 Yes is counted as "reflected" because an observer-only person has `foreignRole`. Q4 and Q8 stay No. The scenario adopts and exports all No, with SC-6 Yes in the evaluation. rules.md checks only the fields; DESIGN §6 (:233) also requires "so Q4 or Q8 is Yes". | DESIGN §6 SC-6 row; DESIGN §6 "so that the exported answers agree with it" | Make SC-06 also require Q4 or Q8 Yes, as DESIGN says, and align rules.md with it. Add a test. |
| M-5 | Major | Safeguard 3: result statements | :2250 (scenario list), :2454-2455 (compare class row), :2540 (export dialog "Outcome" row) | Probe: the scenario list card shows "Outcome: Negated" and a tier with no definition, no Negated sentence and none of the three statements. The compare view shows "Negated" without the Negated sentence. The export dialog row shows the label alone. | DESIGN §5 (:216): "Every class line is followed by its definition, and Negated always carries ..." | Put the class definition, and for Negated the sentence, beside every class label. On the list either add the statements or drop the class and tier. Extend T8 to these three views. |
| M-6 | Major | Data check | :561-570 (DATA-03); rules.md:29; DESIGN §2.3 (:81) | A foreign immediate parent at 100% with its foreign ultimate parent entered at 100% gives the Error "totals 200%" and refuses adoption. DESIGN defines `pctOfEntity` as the voting share a parent controls "directly or indirectly", so 100 is the correct entry. The workarounds are to leave the figure blank or enter 0; both adopt cleanly but misstate the chain. | DESIGN §2.3 field definition; S01 Q1 (chain to the ultimate parent) | Sum only direct holdings: owners plus Immediate-level parents not already in owners. Treat higher levels as the same voting share, not added to it. Add a two-tier chain fixture. |
| M-7 | Major | Citation | :2402 (`AGENCY_GLOSSARY`); user manual:64; foci_regression.js:3126 | The text reads "DoDM 5220.22 Volume 2 says 'DSS' [S05]". S05 is **DoDM 5220.32**, Volume 2 (`foci_sources.md`:21). The wrong number appears on every Reporting panel, the printed report and About, and the test pins it verbatim. | Project rule: no regulatory fact without a citation recorded in `docs/research/`; the citation must match its source | Correct it to "DoDM 5220.32 Volume 2" in the app, the manual and the test. |
| m-1 | Minor | Export | :1863-1888 (`exportRefusals`); :1908 (`buildSf328Record`) | P5: after adoption I edited the frozen `state` (I added a 60% foreign owner) and left the answers alone. The export succeeded, carrying the 60% owner row with Q1 No. The SHA-256 is only a checksum, so a hand-edited or crafted backup can produce this. | SECURITY.md:21-23 (export without a sound adoption is in scope); OD-11 relies on the SF 328 importer, which is not yet built (Gate 3) | At export, re-derive `itemsOf` from `sn.state` and refuse when it differs from `sn.evaluation.items`. |
| m-2 | Minor | Robustness | :2337 (`ANSWER_LABEL[d.baseline]` with no fallback); :2382 (`res.factors.baseline[i]`) | P12: a snapshot `diff` entry with an unknown answer makes the scenario editor throw a TypeError, so the record's scenarios tab cannot render. A short `factors.baseline` array does the same on Result. | DESIGN §2 (normalize everything read from storage) | Add fallbacks, and normalize the snapshot (see B-1). |
| m-3 | Minor | Adoption | :544 (DATA-02); :1787 (`adoptionRefusals`) | P10: adoption date 1900-01-01, which is before the baseline `asOf` of 2026-01-15, is accepted. The next baseline then carries that date. The attestation says the changes "have taken effect as of the adoption date". | DESIGN §2.7 and §10.1 (gating intent) | Refuse an adoption date earlier than the baseline `asOf`, or at least warn. |
| m-4 | Minor | Documentation | fact sheet:41, :67, :95; SECURITY.md:46-47, :73-74; user manual:181-183, :322, :343, :345 | Five overstatements, listed after the table. | SECURITY.md:27-28 (an overstatement is a security finding) | Correct the text: hash = damage check only; CSP = blocks fetches and resource loads; T13 = text fields; remove "layout". |
| m-5 | Minor | Export mapping | :1927-1928 | The `controls` row for a `reportsToForeign` person has citizenship `''`. `person` is `reportsToParty`, which no rule requires, so it can be blank. | DESIGN §10.3 (:347) "citizenship: effective country" | Add a country for the foreign party (or reuse `foreignRoleCountry`) and require `reportsToParty` (a warning) when `reportsToForeign` is true. |
| m-6 | Minor | CI | `.github/workflows/verify.yml`:36, :38, :42 | Actions are pinned to tags (`@v7`), not commit SHAs. Permissions are `contents: read` and no secrets are used, so the risk is low for a verify-only job. HANDOFF already lists this as open. | Supply-chain practice | Pin to full SHAs before any release or attestation workflow. |
| N-1 | Note | Rule text | rules.md:71 (Q4-D6) | The title says "A manager ..." but the rule fires for any person with `reportsToForeign`, including someone who is only an observer or has no role. This over-reaches in the safe direction. | rules.md title against trigger | Retitle as "A person who takes direction ...". |
| N-2 | Note | UI | :2192 (`renderEval`) | The baseline evaluation lists warnings already marked reviewed and does not show them as reviewed. The findings panel hides them. | DESIGN §12 consistency | Show a "reviewed" state, or filter them the same way the panel does. |
| N-3 | Note | UI | :2347 (`scnFindHtml`) | Scenario-level warnings (REP, ORG-01, Q4-02, Q7-02, ADP-04) have no "Mark reviewed" control. This is conservative, since warnings do not block adoption. | DESIGN §4 (warnings can be marked reviewed) | Add the control, or document the choice. |
| N-4 | Note | Design question | DESIGN §6 (:235); rules.md:44, :133 | P9: SC-8 Yes, reflected by a recorded `contingent` right that reaches 20% on exercise, adopts and exports Q1 No. This follows DESIGN (Q1 is measured on present holdings; Q1-03 only warns). | S01 Q1 "subscribe to 5 percent" | Owner to confirm the reading (see Open questions). |
| N-5 | Note | Engine | Q5 revenue derivation; Q7-02 :986-989 | Under a Projected basis, a scenario that removes the only foreign revenue source still shows Q5 Yes, because Q5 reads the Q7 revenue. Only Q7 is explained (Q7-02). | I-5 | Mention Q5 in the Q7-02 message. |
| N-6 | Note | Next baseline | `nextBaselineRecord` | It accepts a snapshot of any form edition and resets the confirmations. That is acceptable, but nothing tells the user when the snapshot's edition differs from the current one. | OD-8 | Show a note when the editions differ. |
| N-7 | Note | Data check | :566-567 (DATA-03) | A parent row with the same name as an owner row is correctly counted once (P14). However, different figures on the two rows are not flagged. | Tool data check | Warn when the two figures differ. |
| N-8 | Note | Test hygiene | foci_regression.js:509 | `DEFERRED_COVERAGE` still lists Q4-02, which T5 covers end to end (:2230-2238). | T3 bookkeeping | Register those cases and remove the entry. |
| N-9 | Note | Export mapping | :1918-1920 (`holdings`) | Holdings rows take the effective country (the controller's country when the affiliate is foreign-controlled), not the country where the affiliate is organized. They also include affiliates under 10%. Both follow DESIGN §2.4 and §10.3 and trip no SF 328 tool error, but Q2 lists foreign interests by their own country. | DESIGN §2.4, §10.3 | Owner may wish to revisit; no change required. |

### The documentation overstatements in m-4

1. **"The hash detects ... hand edits"** (fact sheet:67, SECURITY.md:73-74,
   manual:322). It does not: anyone who edits the file can recompute the
   hash.
2. **"T13: Hostile text renders as text on every view"** (fact sheet:95). B-1
   disproves this.
3. **"Theme and layout settings"** (fact sheet:41, manual:343). There is no
   layout setting; `settingsGet` holds the theme only (:346).
4. **"makes the browser refuse any request" / "blocks every network
   request"** (SECURITY.md:46-47, manual:345). CSP does not govern top-level
   navigation, and B-1 shows why that matters.
5. **"A Yes must also be reflected ... so that the exported answers agree with
   it"** (manual:181-183). This is not true for SC-6 (M-4) or SC-8 (N-4).

## Failure scenarios for the Blocker and the Majors

**B-1. A backup from someone else.**
1. An FSO imports a backup received from a consultant or colleague, which the
   tool explicitly supports.
2. The file carries one adopted scenario. Its frozen snapshot's factor number
   contains a quote that breaks out of the attribute, followed by an element
   with an event-handler attribute. The file's SHA-256 and count are
   recomputed, because the hash is not keyed.
3. Import accepts it. When the FSO opens the scenario's Result tab, or prints
   it, the handler runs.
4. Script in the page can read every record in IndexedDB. These are SF 328
   facts and are CUI.
5. The script can then send them out by assigning `location`.
   `connect-src 'none'` does not apply to navigation.
6. I confirmed that the handler runs, in Chrome, under the exact pinned
   policy.

I have left the payload out of this report on purpose.

**M-1. Contradicted No answers.**
1. A preparer records a Freedonian investor at 3% equity with a warrant to
   reach 20%, then answers every substance-check question No.
2. The result shows "Negated", the scenario adopts, and the export carries
   Q1 No.
3. The tool already holds the fact that SC-8 asks about. It does not hold the
   No answer against that fact. The nominee case (SC-4) behaves the same way
   and shows no warning at all.

**M-2. A foreign-appointed director.**
1. The record shows a U.S. director "appointed by a foreign person" and nothing
   else foreign.
2. The result is Negated at T0, and the export says Q4 No.
3. The form's Q4 asks exactly whether a foreign person can control
   appointments to the governing body.

**M-3. A blank owner country.**
1. Two foreign owners at 3% each are recorded. One has a country; the other's
   is left blank, though in fact it is the same country.
2. The tool answers Q1 No when the true answer is Yes (6% in aggregate from one
   country). It shows no cause and raises no error.

**M-4. A reporting line recorded only on an observer.**
1. A preparer answers SC-6 Yes (a foreign person directs a U.S. manager), but
   records `foreignRole` on an observer instead of `reportsToForeign` on the
   manager.
2. The check shows "Reflected", the scenario adopts, and the export says Q4 No
   and Q8 No.

**M-5. A class label with no context.**
1. A screenshot of the scenario list shows "Outcome: Negated · Tier indication:
   No instrument indicated". It carries no definition, no "not a finding that
   the entity is free of FOCI" sentence, and no statement that DCSA decides.

**M-6. A normal two-tier foreign chain.**
1. A preparer enters the immediate holding company at 100% and the ultimate
   parent at 100%, as DESIGN's own field definition requires.
2. Adoption is refused with DATA-03 "totals 200%".
3. The only ways through are to blank the ultimate parent's figure or enter 0.
   Either misstates the chain in a record that feeds a document certified under
   18 U.S.C. 1001.

**M-7. The wrong document number.**
1. A reader follows the glossary line to "DoDM 5220.22 Volume 2".
2. The source the research recorded as S05 is DoDM 5220.32 Volume 2.
3. I did not check what, if anything, the number shown actually designates.

## A. Rules against their sources

- **Rule text.** The built rule table matches rules.md exactly. Every cited
  source ID is defined.
- **Spot checks against the research files.** I checked Q1, Q2, Q4, Q5, Q7,
  REP, ELIG and TIER. They support the rules at the stated severity, with two
  exceptions: Q4-01 is weaker than S01 Q4 supports (M-2), and the glossary
  cites the wrong issuance (M-7).
- **Deadlines and costs.** No reporting text states a deadline (it matches
  OQ-1), and no cost figure appears (it matches G6, TIER-11).

## B. Safeguards, tested adversarially

1. **Substance check.**
   - **Holds:** any Yes or Unsure blocks Negated. Unsure blocks adoption
     (SC-09). A stale check gives Incomplete. The staleness key is the revision
     plus a content hash, and reverting an edit restores "current", which I
     accept.
   - **Weak:** a No that the record itself contradicts (M-1), and SC-6
     reflection (M-4).
2. **Never suggests.**
   - **Holds:** no control creates an op except the user's add, change and
     remove. Scenarios stay in creation order. T10 lints the strings, and I
     found no advisory phrasing.
3. **Statements.**
   - **Holds:** present and verbatim on every view that §9 lists, and in the
     export JSON.
   - **Weak:** class labels appear without their definitions on the list,
     compare and export dialog views (M-5).
4. **Export gating.**
   - **Holds:** the export requires Adopted status, a valid adoption date not
     after today, a confirmed attestation with name and title, no open error,
     no Undetermined item, and a matching edition. It reads only the snapshot.
   - **Gaps:** the snapshot is not re-checked against itself (m-1), and the
     date can precede the baseline (m-3).

## C. Security

- **No network:** there is no network API, `eval`, `new Function`, string
  timer or external URL in the source, and T1 and T14 test this. The CSP is
  correct for resources but has two weaknesses:
  - `script-src 'unsafe-inline'` allows injected inline handlers (B-1).
  - Navigation is not covered by any CSP directive.
- **Prototype keys** are stripped on load, on import and in the op whitelist.
- **Backup** checks the format, count, size (20 MB) and SHA-256. That catches
  damage, not deliberate edits.
- **CI** is read-only (m-6).

## D. Export mapping (sf328-ref `blankRecord`, OD-6, OD-8, OD-11)

- **Keys:** every `sf328Record` key exists in the SF 328 tool's
  `blankRecord()`. Omitting `submission.annualUnchanged` is allowed, since the
  export may be a subset.
- **Vocabularies:** these match the clone: `ORG_TYPES`, `CLEARANCE`, owner
  kinds, debt kinds, `controls.basis` (through `sfBasis`), consent and
  `covered.relation`.
- **OD-6:** Q8 `individuals[]` carry only the fields that Q8 requires.
- **OD-8:** an edition mismatch refuses export.
- **OD-11:** the export is a draft, and the SF 328 tool re-checks it. The
  tool's own T11 cross-run of the SF 328 validator found none of the required
  rules firing.
- **Gaps:** m-5 and N-9.

## E. Build decisions judged on their merits

- **Agree:**
  - ADP-03 handling of orphaned and refused ops.
  - A person with no role makes Q3 and Q8 Undetermined.
  - `lenderForeignControlledUS` counts as foreign-controlled. This matches the
    S01 Q6 NOTE, and DATA-04 requires the controller's country.
  - Revenue is Undetermined when there is no basis or the same-year figures
    conflict.
  - Q7-02 fires only for a Projected basis.
  - The outcome-class definitions as built.
  - Reverting the content key restores a current check.
  - DATA-03 does not double-count a parent that is also an owner row.
  - REP-04 "(OD-2)", and quoting CSA and DSS as written with a glossary line,
    apart from M-7.
  - The Q5-D5-only explanation text.
  - Resetting confirmations on the next baseline.
- **Disagree:**
  - A blank owner country does not affect Q1 aggregation (M-3).
  - `appointedByForeign` is only a warning, which leaves a path to T0 (M-2).
- **Acceptable, with a note:** Q4-D6 has no role requirement (N-1), and the
  next baseline accepts any edition (N-6).

## F. Tests: what they do not cover

The suite is broad and its tests check what their names claim. I did not
re-run the browser smoke (see "What I checked and ran"). These are not covered:

- **T13:** text fields only. Nothing puts hostile values into the internal
  fields of an imported record, such as snapshot `factors`, `diff`, `outcome`,
  row ids and finding keys. That is how B-1 escaped.
- **T12:** no imported backup carries a shape-valid but hostile or
  inconsistent snapshot through Result, Print and Export (B-1, m-1, m-2).
- **T6:** each question's Yes alone blocking Negated is tested. A recorded fact
  contradicting a No answer is not (M-1). Nothing tests SC-06 against DESIGN
  §6's "so Q4 or Q8 is Yes" (M-4).
- **T3 and T5:** there is no case of a blank owner country in same-country
  aggregation (M-3), and no fixture with a multi-tier foreign parent chain
  (M-6).
- **T8:** nothing checks the class definition or the Negated sentence on the
  scenario list, the compare view or the export dialog (M-5).
- **T11:** no test re-derives answers from the snapshot at export (m-1), and
  none covers an adoption date before the baseline date (m-3).
- **T14:** the browser smoke proves only that `fetch` is blocked. It does not
  cover navigation (relevant together with B-1).
- **T2:** rules.md parity cannot catch a severity that rules.md itself sets
  too low (M-2). That needs a review against the source.
- **The glossary test** (foci_regression.js:3126) enforces the wrong document
  number (M-7).

## Open questions for the owner

1. **M-2:** should `appointedByForeign` make Q4 Yes (a new derivation), or
   should Q4-01 become an Error that blocks Negated?
2. **M-1:** should a recorded fact that answers a substance-check question Yes
   override a No answer, blocking Negated and adoption? This changes DESIGN §6.
3. **N-4:** does S01 Q1's "subscribe to" reach an exercisable option or warrant
   that would reach 5% or more? If it does, Q1 should be Yes rather than a
   Q1-03 warning.
4. **Disclosure timing:** will this repository be public at Gate 2? If so, fix
   B-1 before pushing. This report describes the mechanism but leaves out the
   payload.
