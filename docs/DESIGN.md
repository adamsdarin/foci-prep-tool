# FOCI Prep Tool: design

Status: **approved at Gate 1** (2026-12-12, section 16). Prepared 2026-12-12 by the architect. **Amended 2026-12-13** after the independent build review (`docs/reviews/BUILD_REVIEW_2026-12-13.md`): owner decisions OD-13 to OD-15 (section 16.2), interpretation I-10, design questions DQ-4 to DQ-8 (section 17.4), and the architect's fixes listed in section 15.1. Each amended passage is marked "Build review 2026-12-13" with the finding ID. **Amended again 2026-12-13** after the reviewer's re-check (`docs/reviews/BUILD_REVIEW_2026-12-13_RECHECK.md`): owner decisions OD-16 to OD-18 (section 16.3), which close DQ-4 and the SC-3 part of DQ-6, the architect's re-check amendments listed in section 15.2, and DQ-9 (section 17.4). Each such passage is marked "Re-check 2026-12-13" with the finding ID.

Basis: `docs/research/` as of 2026-12-12 (library release `policy-nisp-20261210-fr-2026-25027`); DCSA web pages checked 2026-12-13 (`docs/research/od7_recheck_2026-12-13.md`). Source IDs (S01, S03, ...) are defined in `docs/research/foci_sources.md` section 1; research open questions are OQ-1 to OQ-17 there. This design adds interpretations (I-n), design questions (DQ-n) and owner decisions (OD-n), all in sections 16 and 17. Nothing regulatory here comes from anywhere but the research files. The full rule table is `docs/design/rules.md`.

Reference implementation: the SF 328 tool, read-only clone at `../sf328-ref` (v1.0.0, 019e17d). Every reuse is named where it applies and listed in Appendix A.

---

## 1. Scope and non-goals

**Users.** Uncleared entities (including those in the facility clearance process) and cleared entities (Gate 0).

**What it does.** The user records an entity's baseline across nine levers plus "other factors". The tool evaluates the ten SF 328 (REV. 7/2026) Yes/No items (Q1 to Q9, Q7 split a and b) [S01] for the baseline. The user then builds scenarios: lists of proposed real-world changes to the baseline. For each scenario the tool:
1. applies the changes and re-evaluates the ten items, showing which answers change and why;
2. runs the substance check (section 6);
3. lists the 117.11(b) factors that remain;
4. classifies the outcome (section 5);
5. gives an instrument tier indication (section 7);
6. shows reporting warnings for cleared entities and eligibility notes for uncleared ones (section 8);
7. shows the required statements and disclaimer (section 9);
8. once the user marks the scenario Adopted with a date and an attestation, exports it as JSON for the SF 328 tool (section 10).

**Non-goals.**
- **It never suggests changes.** The tool evaluates only changes the user enters. It has no optimizer, no generated or template scenarios, no "what would make this No" feature, no ranking or "best scenario" marker, and scenarios are always listed in creation order. Messages state facts and sources ("Question 3 is Yes because a person with non-U.S. citizenship holds a director role"), never a remedy ("remove the director"). Data-entry prompts ("enter the percentage") are allowed. Enforced by review and by a phrase lint in the tests (section 14, T10).
- **Indications, not determinations.** The outcome class and instrument tier are indications. DCSA decides FOCI and mitigation [S03 §117.11(c)(1); S05 Encl. 3 para 3.d(3)].
- **No cost figures.** The research found no citable cost for any instrument [lever_map.md §4; G6]. The cost slot exists but is empty (section 7.4).
- **No deadlines.** Part 117 gives no number of days for changed-condition reports [S03 §117.8(c)(7); G5; OQ-1]; the tool shows none.
- **Not the SF 328 tool.** It does not fill the PDF, collect supporting documents, write Remarks, check supporting items or handle certification. Those stay in the SF 328 tool, which receives the export.
- Not legal advice; no CFIUS analysis beyond the foreign-person definition the form uses; no drafting of agreements or supplements; no classified information.

---

## 2. Data model

### 2.1 Record shape

One IndexedDB record per entity (the SF 328 tool's one-record-per-subject pattern, `blankRecord()`/`normalizeRecord()`). Scenarios live inside the record, so a backup of a record carries everything about that entity.

```
record = {
  id, schema: 1, created, updated, parentId,        // parentId: record this baseline was started from (2.8)
  entity:   { ...profile, 2.2 },
  baseline: { asOf, complete: {L1,L2,L3,L5,L7,L8,L9,OTHER},
              owners[], board:{votingSeats}, rights[], people[], parents[], affiliates[],
              segments[], debts[], revenue:{fiscalYear,totalForeignPct,sources[]},
              arrangements[], otherFactors[] },
  scenarios: [ scenario, 2.6 ],
  dismissed: {},                                     // reviewed baseline warnings: key -> note
  audit: [ {ts, action, detail} ]
}
```

Conventions reused from the SF 328 tool so the export maps without conversion: numbers and percentages are stored as strings and parsed with `num()`; booleans are `true`/`false`; every list row has an `id` from `uid()`; option values use the SF 328 tool's exact strings (2.4).

### 2.2 Entity profile (`entity`)

| Field | Values | Used by |
|---|---|---|
| legalName, operatingName, address, cage, natureOfBusiness, fyEnd | text | ENT-01, REP-02, export |
| orgType | SF 328 `ORG_TYPES` | ENT-03, export |
| publiclyTraded | '', Yes, No | REP-13, export |
| clearance | '', uncleared, cleared | ENT-02, section 8 |
| inProcess | bool (uncleared only) | ELIG-01, ELIG-02 |
| highestCleared | bool (cleared only) | ENT-04, REP-11 |
| isSubcontractor | bool | REP-09 |
| existingMitigation | None, Board resolution, Security control agreement, Special security agreement, Voting trust, Proxy agreement, Other | REP-10 |
| proscribedAccess | bool: the entity requires or expects access to proscribed information | TIER-07, TIER-08 |
| lastSf328Date | ISO date | export `submission.priorDate` |

The entity profile also carries the input for `baseline.asOf` ('Baseline "as of" date', id `baselineAsOf`), the date the baseline structure is recorded as of. The DATA date check and DATA-02 read it, and editing it is a baseline edit. (Build-review addition, 2026-12-13: the field was in the data model but had no input, so a first baseline's date was always blank.) Re-check 2026-12-13 (R-9): a date after today raises DATA-02 on this field, and adoption is refused while it is blank (ADP-06, 2.7).

### 2.3 The levers

The nine levers are the project's taxonomy, not a source's [OQ-10]; the UI says so once, in the help text. Each lever is one step of the baseline screen. "Foreign only" lists hold foreign persons only, as in the SF 328 tool's tables; DATA-04 refuses U.S. rows there.

| Lever | Collection | Fields (beyond `id`) | Items it can decide |
|---|---|---|---|
| L1 Foreign ownership percentage and chain | `owners[]` (foreign only) | name; kind (SF 328 owner kinds); country; foreignControlled; controlledBy; controllerCountry; govt; pctEquity; pctVoting; pctClassMax (highest share of any one class); pctCommitment (share of total capital commitment, including subscribed); indirect; via (intermediate holder); affiliateGroup (label that joins affiliated holders); nominee; beneficialOwner; investorsIdentified ('', Yes, No, Not applicable); contingent (option, warrant, conversion, buy-back: text); pctOnExercise. Re-check 2026-12-13 (R-6): `pctOnExercise` is the total percentage the holder would hold once the right is exercised, not the increase, because Q1-D4 and the Q1 needed-input test read it that way (I-10). Its label is "% held in total after exercise" and its hint reads: "The total percentage this holder would hold once the right is exercised, counting what it holds now. Not the increase: a holder at 3% with a right to 3% more enters 6." The hint sits with the field, or in the owners table's hint if the build has no field hints. The key is unchanged | Q1, Q4 |
| L2 Board seats, observers, veto and negative-control rights | `board.votingSeats`; `rights[]` (foreign only); board and observer persons are in `people[]` | rights: holder; country; foreignControlled; govt; kind (Elect or appoint directors; Remove directors; Appoint or remove officers or managers; Veto or consent over decisions; Binding authority to act for the entity; Other power over decisions or activities; Observer or attendance right; Information right); seats (for elect/appoint); decisions; basis (Ownership or voting rights; Governance documents; Contract, side letter or investor rights; Debt covenant; Informal or oral understanding; Other); acts ('', Alone, Only with consent of others); consentForeign; waived | Q3, Q4, Q5 |
| L3 Key management personnel and L4 Senior management official | `people[]` (mixed) | name; title; citizenship; immigration; residesUS ('', Yes, No); clearance (SF 328 `CLEARANCE`); roles {director, committee, officer, manager, smo, fso, itpso, otherKmp, observer}; requiresPCL; appointedBy; appointedByForeign; foreignRole (position with, or consultant or representative for, a foreign person); foreignRoleParty; foreignAddress (address of that foreign person; added in build slice S4 because the SF 328 Q8 instructions require it [sf328.md §3 Q8], OD-6); foreignRoleCountry; reportsToForeign; reportsToParty; heldAt. Build review 2026-12-13 (m-5, OD-13): reportsToCountry (country of the foreign person in `reportsToParty`) and appointedByCountry (country of the appointer in `appointedBy`); for an entity controlled by a foreign person, each is the controller's country (the effective-country convention, 2.4). `foreignRoleCountry` is not reused: it belongs to the Q8 party, which can be a different foreign person. Re-check 2026-12-13 (R-10, OD-16): `appointedByForeign` records **present** power, because S01 Q4 asks whether a foreign person "have ... the power ... whether or not exercised" [sf328.md §3]. Its label is "A foreign person can appoint or remove this person now" and its hint reads: "Tick when a foreign person, or an entity a foreign person controls, holds the power to appoint or remove this person today, whether or not it has used that power. Leave it clear when the person was appointed by a foreign person that no longer holds that power." `appointedBy` is labelled "Name of the person who holds the power to appoint or remove this person", and `appointedByCountry` "Country of that person (for an entity controlled by a foreign person, the controller's country)". The keys are unchanged, so stored records keep their fields | Q3, Q4, Q8 |
| L5 Corporate structure | `parents[]`, `affiliates[]` (mixed) | parents: name; level (Immediate, Intermediate, Ultimate); country; foreignControlled; govt; pctOfEntity (voting share it controls in the entity, directly or indirectly; an Intermediate or Ultimate parent controls the same share through the Immediate parent, so DATA-03 does not add it again, build review 2026-12-13, M-6); clearance (Cleared, Excluded, Not cleared); managesEntity. affiliates: name; relation (Subsidiary, Affiliate, Joint venture); country; address; foreignControlled; owner (which family member holds it); pctOwned; cleared; cage; purpose; controlling; techShare | Q1, Q2, Q4, Q5 |
| L6 Organizational structure | `segments[]` | name; kind (Division, Branch office, Business unit, Location); cage; cleared; performsClassified; separation (None, Physical, Organizational, Physical and organizational); sharesFacilitiesWithForeign; sharesNetworksWithForeign | none (ORG rules) |
| L7 Foreign debt | `debts[]` (foreign only) | SF 328 debt fields (creditor, country, kind, amount, collateral, convertible, conversionPct, inDefault, controlCovenant) plus role (Borrower, Surety, Guarantor, Other); lenderForeignControlledUS; pledgedEquity; foreignControlled; heldAt | Q4, Q5, Q6 |
| L8 Foreign revenue share | `revenue` | fiscalYear (last completed); totalForeignPct; sources[] {name, country, address, pct, nature, foreignControlled, heldAt}; in scenarios only: basis (Projected, Actual) | Q5, Q7a, Q7b |
| L9 Contracts and agreements | `arrangements[]` (foreign only) | SF 328 arrangement fields (party, country, address, nature, pctIncome, tech, sensitive, exportCtl, usgSupplier, usgDetail, substantial) plus kind (Contract, Agreement, Understanding, Grant, Side letter, Arrangement, License, Supply, Service, Partnership or joint venture, Other); form (Written, Oral, Implied); foreignControlled; heldAt | Q5 |
| Other factors | `otherFactors[]` | description; party; country | Q9 |

The SMO lever (L4) is the person in `people[]` with role `smo`; it has its own step because KMP-01 and KMP-02 turn on it. A person whose only role is `observer` is not in a management position (Q3-02, OD-4).

`heldAt` names the family member or segment where an item sits (blank means the entity). The engine ignores it when deciding answers (I-6); it exists so ORG-01 can show that moving an item changes nothing.

### 2.4 Shared conventions

- **Foreign.** A row is foreign when its country or citizenship has no U.S. token, or `foreignControlled` is true (an entity controlled by a foreign person is a foreign person [S12 §800.224(b); S01 Definitions]). Every list that has `foreignControlled` also has `controlledBy` and `controllerCountry`. The **effective country** of a row is `controllerCountry` when `foreignControlled` is true, otherwise `country`; aggregation (Q1-D2) and the export use it, because the SF 328 tool decides foreignness from the country text and asks for "the country of whoever controls it". The U.S. test is the SF 328 tool's `isUS()` with its `US_TOKENS`, copied unchanged, so both tools classify the same text the same way; a dual national holding U.S. citizenship is not foreign (I-8). Blank is never U.S.: it is unknown (DATA-05).
- **Placeholder country text** (re-check 2026-12-13, R-2; tool data check, no regulatory claim).
  - **The list.** A country or citizenship value is a placeholder when its normalized form is empty or is one of: `unknown`, `tbd`, `na`, `none`, `various`, `multiple`, `other`, `foreign`. The normalized form is the value trimmed, lower-cased, with every character other than a letter or digit removed (the SF 328 tool's `normCountry`). So "Unknown", "TBD", "N/A", "NA", "None", "Various", "Multiple", "Other", "Foreign", "?" and "-" are placeholders in any case and with surrounding spaces. A value is matched whole: "Ruritania (TBD)" is not a placeholder. The list is the tool's own; no source lists placeholders.
  - **Where it applies.** Every field that holds a country or citizenship: `country` in every list that has it, `controllerCountry`, people's `citizenship`, `foreignRoleCountry`, `reportsToCountry` and `appointedByCountry`.
  - **How it is read.** Exactly as a blank, everywhere the tool reads a country or citizenship:
    - it is never U.S.;
    - in the foreign-only lists the row still counts as foreign, as a blank row does;
    - it is not a non-U.S. country, so every rule that tests for a non-U.S. citizenship or for "organized abroad" (for example Q1-D3, Q2-D1, Q3-D1, KMP-02) does not count it;
    - it forms no same-country group (Q1-D2, Q1-D4) and is a blank effective country for the Q1 needed-input test (3.2);
    - it is a blank for every needed input in 3.2 and every blank test (DATA-04, DATA-05, Q1-05, Q4-03).
  - **Shown.** DATA-07 (Note) names each placeholder. The messages of the blank tests name the placeholder text when it is the cause.
  - **Not changed.** The stored text is never rewritten, and the export carries it as entered; the SF 328 tool's own rules check it there.
  - **Accepted consequences.** (1) Where a placeholder used to decide an item, the item is now Undetermined. For example, a director recorded with citizenship "Foreign" made Q3 Yes; now Q3 is Undetermined and DATA-05 asks for the citizenship, which the Q3 instructions ask for anyway [S01 Instructions Q3; sf328.md §4]. Undetermined blocks adoption and export, so this cannot let an export understate. (2) "NA" is also the two-letter code for Namibia. A user who means Namibia is asked for the country's name.
- **Foreign interest (Q2 only).** An affiliate counts for Q2 only when organized abroad; a U.S.-organized, foreign-controlled affiliate does not (Q2-D1) [S01 Definitions; S03 §117.3(b)].
- **Vocabularies copied verbatim from `sf328_app.html`:** `ORG_TYPES`; `CLEARANCE`; owner kinds; `controls.basis` and `controls.consent` options; debt kinds; `covered.relation`; `REASONS` keys. A test compares them with the clone (T11).

### 2.5 Completeness confirmations

An empty table cannot show that nothing exists. Each lever step ends with "I have recorded every [item] in this area" (`baseline.complete.<lever>`). An item that depends on an unconfirmed area and would otherwise be No is Undetermined (LEV-01). Scenarios inherit the baseline's confirmations and cannot change them.

| Item | Depends on |
|---|---|
| Q1 | L1, L5 |
| Q2 | L5 |
| Q3 | L2, L3 |
| Q4 | L1, L2, L3, L5, L7 |
| Q5 | L2, L5, L7, L8, L9 |
| Q6 | L7 |
| Q7a, Q7b | L8 |
| Q8 | L3 |
| Q9 | OTHER |

### 2.6 Scenarios as deltas

```
scenario = { id, name, description, created, updated,
             status: 'draft' | 'adopted' | 'set aside',
             revision,                                   // +1 on every change to ops
             ops: [ { id, lever, op: 'add'|'update'|'remove'|'set',
                      list, rowId, row, fields, path, value, note, created } ],
             sc: { answers: {SC-1..SC-8: 'yes'|'no'|'unsure'}, notes: {}, confirmedRevision, confirmedAt },
             dismissed: {}, adoption: null | adoption, audit: [] }
```

- `list` is one of: owners, rights, people, parents, affiliates, segments, debts, revenue.sources, arrangements, otherFactors.
- `set` paths are whitelisted: entity.operatingName, entity.address, board.votingSeats, revenue.fiscalYear, revenue.totalForeignPct, revenue.basis. Nothing else can be set.
- `update.fields` accepts only that list's own field names (2.3). Prototype keys are refused (the SF 328 tool's `BAD_KEYS`).
- Each op carries an optional `note`: the user's description of the real-world change. Notes feed the change summary in the export (section 10).

### 2.7 Adoption record

```
adoption = { date,                                       // ISO; not in the future and not before the baseline asOf (DATA-02; build review 2026-12-13, m-3); the baseline asOf must be entered (ADP-06; re-check 2026-12-13, R-9)
             attest: { confirmed: true, textVersion, text, byName, byTitle, at },
             adoptedAt, baselineHash,                     // SHA-256 of the canonical baseline when adopted (below; re-check R-3)
             snapshot: { version, state, evaluation, ... } } // frozen; stored exactly as written (OD-18); readers use only its checked copy
```

Attestation text (version 1, stored verbatim with the record):

> I attest that every change in this scenario has taken effect as of the adoption date; that the structure recorded here is the structure actually adopted; and that no side letter, understanding or other arrangement keeps a foreign person's ownership, control or influence outside what is recorded. I understand that the SF 328 is certified under 18 U.S.C. 1001 and that DCSA decides whether the entity is under FOCI.

An adopted scenario is read-only. "Reopen as draft" clears `adoption` with an audit entry, as the SF 328 tool's "Reopen as draft" does. Editing the baseline afterwards does not change the snapshot; ADP-04 warns.

**Baseline hash** (re-check 2026-12-13, R-3). `baselineHash` is the SHA-256 of a canonical form of `{entity, baseline}`:
- object keys are sorted;
- every object member whose value is blank is left out, where blank means `''`, `false`, `null`, or a list or object that is empty after the same reduction;
- list elements are kept, in order (an element is never left out, though its own blank members are).

So a field added in a later release with a blank default does not change the hash of a record written before it, and ADP-04 fires only on a real edit. Clearing a filled field, or unticking a ticked one, still changes the hash. A field added later must default to `''` or `false`; a field that needs any other default needs a versioned hash first, which is a design change. Records adopted by unreleased builds before this amendment carry the earlier hash and may show ADP-04 once; no released record exists.

**Snapshot reasons.** Each reason in `snapshot.evaluation.items[k].reasons` carries the derivation's rule ID, its finding `key` (the row or group it names) and its message. The key is added by this amendment (R-4) so that export can compare reasons without their text (10.1). A reason with no key, from a snapshot made by an unreleased earlier build, does not match, so that adoption must be reopened and adopted again before it exports; no released snapshot exists.

**The stored snapshot** (OD-18, re-check 2026-12-13, R-1).
- **Written once.** The snapshot is written at adoption, and storage never rewrites it. Every save writes `adoption.snapshot` exactly as it was read: the same JSON value, deep-equal, whether or not this release can read it.
- **Checked in memory.** On every read, `normalizeSnapshot` builds a checked copy in memory. Every reader uses only that copy: the result, print and compare views, export, the next baseline and the substance-check view. The copy is never saved. A key this release does not know is therefore kept in storage and dropped only in memory. (Keeping a readable snapshot as stored is the architect's application of OD-18 to the "same path, wider" part of R-1.)
- **Version.** Each snapshot carries `version`, an integer: 1 now, and a missing value reads as 1. A higher version is refused with the reason "made by a later release ([snapshot.release])", so the user knows which release reads it.
- **Unreadable by this release.** A snapshot from which the checked copy cannot be built is unreadable by this release. It stays in storage exactly as stored: never overwritten, never erased by a later save, never rendered (no value from it reaches any view) and never exported. The reason is computed on each read and is not stored, so a release that can read the snapshot is not misled. The reason names the field that failed; any stored value it quotes is escaped like all text.
- **What the user sees.** The scenario stays Adopted and read-only. Its list card and result page say "The frozen snapshot of this adoption cannot be read by this release: [reason]". Export (10.1) and "Start next baseline" (2.8) are refused with that reason.
- **Reopen.** "Reopen as draft" is the only action that removes an unreadable snapshot. Its confirmation says that the snapshot will be discarded from this record and that a backup made before reopening still holds it. The audit entry records the discard and the reason.
- **Before this amendment.** A record whose snapshot an earlier build already set to null (the R-1 defect) shows "no frozen snapshot", as before; nothing can recover it. No released record exists.

**Backups and unreadable snapshots** (OD-18; the architect's rule, re-check 2026-12-13).
- **Import keeps the build-review rule** (B-1): a backup file holding any snapshot this release cannot read is refused whole, naming the record and the scenario, before anything is shown or stored. A file is untrusted input, and a crafted snapshot was the B-1 attack path. So this release never takes in, from a file, a snapshot it cannot check.
- **Backup export writes each snapshot exactly as stored**, readable or not. A backup is a copy of storage, and OD-18 forbids altering or erasing the snapshot. Before writing a full backup that holds an unreadable snapshot, the tool names each one (record, scenario, reason), says that this release will refuse to import such a file and that a release that reads those snapshots can import it, and offers three choices:
  - "Write full backup": every record as stored. This release cannot import the file.
  - "Write backup without these records": the records holding an unreadable snapshot are left out of the file, not altered. The dialog names them. This release can import the file.
  - "Cancel".
- **Import in "replace" mode over an unreadable snapshot** (orchestrator, within OD-18, re-check 2026-12-13). When a replace import would overwrite a stored record that holds a snapshot this release cannot read, the tool first names each such record, says its stored snapshot cannot be read by this release and will be lost, and asks for explicit confirmation, with Cancel as the default. Cancel leaves storage untouched. Merge mode, and a replace that touches no such record, are unchanged.
- **Why.** One check decides storage, display, export and import. What this release cannot read, it neither shows, exports nor takes in from a file, and it never destroys, in storage or in a backup. The second choice gives the user a backup that this release can restore without dropping anything from storage.

### 2.8 Next baseline

"Start next baseline from this adopted scenario" creates a new record whose baseline is the adopted snapshot state, with `parentId` set and an audit entry. The earlier record is untouched. This is the SF 328 tool's `startNext()` pattern. Built in slice S11: `asOf` is the adoption date; every completeness confirmation, scenario and reviewed warning is cleared, so each area must be confirmed again for the new date; the earlier audit is not copied; revenue is the Q7 revenue used by the adopted snapshot, as in the export. Re-check 2026-12-13 (OD-18): it reads only the checked copy of the snapshot, and is refused, with the reason, when the snapshot cannot be read by this release (2.7).

---

## 3. Scenario engine

Pure functions, no DOM, so the tests call them directly as the SF 328 suite calls `validate()`.

### 3.1 Apply

`applyScenario(record, scenario) -> { state, orphans, touched }`

1. `state = clone({ entity, ...baseline })`. The baseline is never mutated (tested, T5).
2. Apply `ops` in order. `add` inserts a row (new id if missing; a duplicate id is an orphan). `update` finds the row by id and sets whitelisted fields. `remove` deletes by id. `set` writes a whitelisted path. An `update` or `remove` whose row is missing is recorded in `orphans` and skipped (ADP-03).
3. `touched` records each (list, rowId, fields) changed, for the reporting rules and ORG-01.
4. **Revenue for Q7.** `state.revenueQ7` is the scenario's revenue only if the scenario set `revenue.basis` to Actual and changed `revenue.fiscalYear`; otherwise it is the baseline's revenue and the scenario's revenue is shown as a projection (Q7-02, I-5).

### 3.2 Evaluate

`evaluate(state, complete) -> { items, facts, tier, factors, findings }`

For each of the ten keys `1, 2, 3, 4, 5, 6, 7a, 7b, 8, 9`:
1. Run that item's derivation rules (rules.md, IDs with `-D`). If any fires, the item is **Yes**; the fired messages are its reasons.
2. Otherwise, if a dependency in 2.5 is unconfirmed, or a needed input is blank, the item is **Undetermined**, with the cause. Needed inputs: Q1, a foreign owner with all four percentages blank or a parent with blank country or `pctOfEntity`; Q2, an affiliate with blank country or `pctOwned`; Q3, a person with blank citizenship; Q4, a foreign owner with blank `pctVoting` or a parent with blank country; Q7a/7b, blank `fiscalYear` or `totalForeignPct`.
   - Recorded from the build (slices S4 to S6, where this list was silent): Q3 and Q8, a person with no role chosen; Q4, a right with no kind chosen; Q5, a foreign right with no basis chosen; Q7a/7b, a revenue source with no percentage, a scenario revenue change with no basis, or actual figures that conflict with the baseline's for the same fiscal year.
   - Build review 2026-12-13, Q1 (M-3): a foreign owner with a blank **effective country** (2.4) is a needed input when it could change the answer. The test, for equity and for voting separately: the summed figures of all foreign owners with a blank effective country, plus the largest summed figures of the owners of any one recorded effective country (0 when there is none), is 5 or more. Each owner is counted as Q1-D2 and Q1-D4 count it (an owner with `pctOnExercise` at the larger of its present figure and `pctOnExercise`). The test is exact: it is the largest same-country total any assignment of the blank countries could give, so a blank that cannot change Q1 leaves Q1 No. Q1-05 (Warning) also asks for every blank owner country, because the Q1 instructions ask each owner's citizenship or country of registration [S01 Instructions Q1 item (4); sf328.md §4]. DATA-05 is not extended to owners: Q1-D1 does not depend on country, so an Error on every blank owner country would block adoption where no answer depends on it.
   - Build review 2026-12-13, Q1 (OD-15): a foreign owner with `contingent` filled and `pctOnExercise` blank, because a right on exercise can now make Q1 Yes (Q1-D4, I-10).
   - These Q1 causes apply only when no Q1 derivation fires (Yes wins, below).
   - Re-check 2026-12-13 (R-2): wherever this list says a country or citizenship is blank, a placeholder (2.4) is blank too.
3. Otherwise the item is **No**.

Yes wins over Undetermined: recorded data that answers Yes stands even when the area is not yet confirmed. A blank input never gives No: that is the contract every needed input above serves.

`facts` (for section 7) and `findings` (all non-derivation rules, run through the SF 328 tool's `validate()`/`tally()` pattern with a context `{record, scenario, state, baselineEval}`) are computed in the same pass.

### 3.3 Diff

Per item: `unchanged`, `yes->no`, `no->yes`, or `undetermined` (either side Undetermined). The scenario result shows a ten-row table: item, form wording, baseline answer, scenario answer, change, reasons (rule IDs and messages).

### 3.4 Remaining 117.11(b) factors

For baseline and scenario, the eight factors [S03 §117.11(b)(1)-(8)] are listed with a status:
- (b)(5) source, nature and extent: **present** when any of Q1 to Q4 is Yes, with whether foreign interests hold a majority or minority position (from the facts in section 7) and the immediate, intermediate and ultimate parents recorded.
- (b)(7) foreign government ownership or control: **present** when an owner, parent or right holder has `govt` true.
- (b)(8) any other factor: **present** when Q9 is Yes or any substance-check answer is Yes or Unsure.
- (b)(1), (b)(2), (b)(3), (b)(4), (b)(6): "Considered by DCSA; this tool holds no information on it." The tool never marks these absent.

---

## 4. Rules

The full list, with ID, severity, rule, firing condition, why and reference, is `docs/design/rules.md` (106 rules: 26 errors, 28 warnings, 52 notes, of which 24 are derivations). At Gate 1 there were 98 (24, 25, 49; 22 derivations). Build review 2026-12-13 added six: Q1-D4 and Q4-D7 (derivations), Q1-05, Q4-03 and DATA-06 (warnings) and SC-10 (error); it changed the triggers of DATA-02, DATA-03, Q1-03, SC-06 and SC-08, the title and reason of Q4-01 (its trigger is unchanged), and retitled Q4-D6. That gave 104 (25, 28, 51; 24 derivations). Re-check 2026-12-13 added two: ADP-06 (error) and DATA-07 (note). It changed the title, trigger, reason and reference of Q4-D7 (OD-16, R-10), the reason and reference of Q4-01 (OD-16), the title and trigger of Q4-03 (OD-16, R-2), the title, trigger and reason of DATA-02 (R-9), and the triggers of DATA-04, DATA-05, Q1-05 (R-2), SC-10 (OD-17) and ADP-04 (R-3). Severities of existing rules are unchanged. The amendment logs at the top of rules.md list each change.

**Shape (reused).** Each rule is data, registered with the SF 328 tool's `rule(id, sev, area, title, why, ref, check)`, where `check(ctx)` returns findings `{msg, go, key}`. Derivation rules add `item: '<key>'`. `validate()`, `tally()` and warnings marked reviewed with a note (`dismissed[key]`) are copied from the SF 328 tool. The generated catalog `02_DOCS/FOCI_Rule_Catalog.md` is produced from the build by the SF 328 tool's `make_rule_catalog.py`/`dump_rules.js` approach.

**Severity.** Error blocks adoption and therefore export; the result is labeled provisional while errors are open. Warning needs a human decision and can be marked reviewed with a note. Note is information. Reporting duties are warnings so they cannot be silently cleared without a note.

**Where a warning can be marked reviewed** (build review 2026-12-13, N-3; recorded at the re-check, 2026-12-13). Warnings are marked reviewed from the baseline's findings panel, and the baseline evaluation shows them as reviewed, with the note. No warning can be marked reviewed from a scenario's result, so warnings that only a scenario raises (for example the REP warnings, STR-05, ORG-01, Q4-02, Q7-02 and ADP-04) have no "Mark reviewed" control, and `scenario.dismissed` (2.6) stays empty. This is deliberate:
- a warning blocks neither adoption nor export, so a review there would unlock nothing;
- a scenario changes with every edit, so a note written against one version could be read as covering a later one;
- keeping each warning in view on every result is the more conservative choice.

**Grounding.** Every row cites a research source and pinpoint, except tool data checks ("Tool data check", no regulatory claim, as in the SF 328 tool) and product safeguards, which also cite their regulatory anchor. Anything the research does not support is in section 17, not in the table.

---

## 5. Outcome logic

Let **B** be the set of baseline items that are Yes and **S** the set of scenario items that are Yes. Tiers are compared by rank (T0 < T1 < T2 < T3 < T4), first on `high`, then on `low` (section 7). Apply these steps in order; the first that matches decides.

1. **Incomplete.** Any baseline or scenario item is Undetermined, or any substance-check answer is blank or stale (SC-00). Show "Cannot classify yet" and the causes. No class.
2. **Negated.** S is empty **and** every substance-check answer is No **and** no No is contradicted by the record (section 6.1). Any Yes, Unsure or contradicted No on the substance check blocks this step. Build review 2026-12-13 (M-1, OD-14): the contradicted-No condition added; it is read from `substanceCheck().blocksNegated`.
3. **Adds FOCI indicators.** S contains an item not in B, or the scenario tier is higher than the baseline tier. (A scenario that removes some items while adding others falls here; the result page lists both.)
4. **Reduced.** B minus S is not empty, or S equals B and the scenario tier is lower.
5. **Not reducible by restructuring.** Everything else: S equals B and the tier is unchanged. (Includes an empty scenario on a baseline with any Yes, and a scenario whose items are all No but whose substance check has a Yes, an Unsure or a contradicted No while the baseline was already all No.)

While any Error finding is open, the class is shown with "Provisional: N errors open". Adoption requires no open errors, so an adopted scenario always has a final class.

Display labels and the fourth class are OD-1. Every class line is followed by its definition, and Negated always carries: "Negated is this tool's term for a structure in which every SF 328 item is No and the substance check found nothing. It is not a finding that the entity is free of FOCI, and it is not negation in DoD's sense, which refers to voting trust and proxy agreements [S05 Glossary Part II]."

Build review 2026-12-13 (M-5): this holds on every view that shows a class label, not only the result page: the scenarios list (if its cards show the class), the comparison view, the printed report and the adoption and export dialogs. A class label never appears without its definition, and Negated never without the sentence above.

---

## 6. Substance check

Asked on every scenario, including the empty one, about the structure as it would stand after the changes. Answers: Yes, No, Unsure; a note is required for Yes and Unsure. **Any Yes or Unsure, or a No that the record contradicts (6.1), blocks Negated** (section 5, step 2). Answers are tied to `scenario.revision`; any change to the scenario marks them stale until re-confirmed (SC-00).

A Yes must also be reflected in the recorded structure, so that the facts it describes reach the evaluation and the export: each question has a consistency rule (Error) that fires when its Yes is not reflected. Where the "Must be reflected as" column names an item, that item must be Yes; where it names only lever data, the data is required but need not make an item Yes (for example a contingent right that would give under 5% on exercise). Build review 2026-12-13 (m-4): the earlier wording, "so that the exported answers agree with it", overstated this.

**The record wins** (build review 2026-12-13, M-1, OD-14). The reverse also holds: when the recorded structure already shows what a question asks about, a No answer is contradicted. It counts as Yes for blocking Negated (section 5, step 2), and SC-10 (Error) blocks adoption until the answer and the record agree. Section 6.1 gives the test for each question.

| # | Question | A Yes means | Must be reflected as | Rule | Basis |
|---|---|---|---|---|---|
| SC-1 | Alongside this scenario, does any side letter, understanding (written or oral, express or implied) or other arrangement with a foreign person exist or is one proposed, including one that keeps, restores or compensates for something the scenario removes? | An arrangement within Q5's own words exists. | An arrangement in L9, so Q5 is Yes (and a right in L2 if it carries a power). | SC-01 | S01 Q5; Definitions "Arrangement", "Understanding" |
| SC-2 | After these changes, does any foreign person hold a right, in governance documents, a contract, an investor or lender agreement or informally, to veto, block, approve or consent to any decision of the entity, or to require it to act or not act? | A power over decisions exists. | A foreign right of kind veto or consent in L2, so Q4 is Yes. | SC-02 | S01 Q4; Instructions Q4 and NOTE; OD-5 |
| SC-3 | Does any foreign person, or anyone appointed by or acting for one, attend governing-body or committee meetings or receive board materials as an observer, adviser or similar, and could that person affect the entity's decisions (for example by being consulted, or able to delay, recommend or object)? | Influence through a seat that is not a vote. | An observer right in L2, and Q4 or Q9 Yes. | SC-03 | S01 Definitions "Influence"; Q9; G11; OD-4 |
| SC-4 | Does any person hold shares, votes, a board seat or an office as nominee, proxy, trustee or agent for a foreign person, or under a foreign person's direction? | Ownership or a position is held for a foreign principal. | The beneficial owner in L1 (`nominee`, `beneficialOwner`), or a foreign elect/appoint or binding-authority right in L2. | SC-04 | S01 Q1; Definitions "Beneficial Owner", "Nominee Share", "Proxy"; S12 §800.224(b) |
| SC-5 | Does the entity depend on a foreign person for funding, credit, guarantees, revenue or other financial support it needs to operate, including support proposed to replace what the scenario removes? | Financial dependence on a foreign person. | Debt (L7), revenue (L8), an arrangement (L9) or an other factor, so Q5, Q6, Q7 or Q9 is Yes. | SC-05 | S01 Q6, Q7; S03 §117.11(d)(1)(iii), (d)(2)(iv)(C) |
| SC-6 | Does any U.S. officer, director, manager or employee report to, take direction from, or need the approval of a foreign person (including officers of a foreign parent or affiliate) on the entity's business? | A foreign person can direct the entity's people. | `reportsToForeign` on that person (L3), so Q4 is Yes through Q4-D6; or `foreignRole` on a person in a management position, so Q8 is Yes through Q8-D1. `foreignRole` on an observer only does not reflect it, because Q8 stays No. Build review 2026-12-13 (M-4): rules.md SC-06 now tests this. | SC-06 | S01 Q4, Q8 |
| SC-7 | Do any of this scenario's changes move a foreign person's power or interest into a different form (for example shares into debt, options or a trust; a board seat into an observer or adviser role; a direct holding into an intermediary; an office into a consulting agreement) while that person keeps the ability to direct or influence the entity? | Foreign control kept in a new form. | Q4 or Q9 Yes, with the new form recorded in its lever. | SC-07 | S05 Encl. 3 para 3.a; S01 Instructions Q4 NOTE; S12 §800.224(b) |
| SC-8 | Does any foreign person hold an option, warrant, conversion right, buy-back, reversion or other right that would give, restore or increase ownership or control on an event or at its choice? | Contingent control or ownership. | `contingent` or `pctOnExercise` on an owner (L1), or a debt with `convertible` or `conversionPct` (L7). Build review 2026-12-13 (OD-15): the percentage fields added, so a right recorded only by its percentage counts; at 5% or more on exercise, Q1 is Yes (Q1-D4). | SC-08 | S01 Q1 ("subscribe"; I-10); Instructions Q4 NOTE, Q6 |

SC-09 (Error) blocks adoption while any answer is Unsure.

### 6.1 Record tests: when a No is contradicted (build review 2026-12-13, M-1, OD-14)

A record test applies the owner's rule: the record wins when it already shows what the question asks about. Each test reuses the lever data of the "Must be reflected as" column, but only the part that itself establishes the fact asked about. Item answers in that column (for example "Q5 is Yes") are not used, because a Yes item does not show the fact. Using them would force a Yes that may be untrue. Choosing that part is the architect's application of OD-14; the owner is asked to confirm it (DQ-6). The exception is SC-3, whose test the owner set from the people table (OD-17, re-check 2026-12-13).

| # | The No is contradicted when the scenario state has | Why this data and not the rest of the column | Basis |
|---|---|---|---|
| SC-1 | an arrangement (L9) of kind Side letter, Understanding or Arrangement, or of form Oral or Implied; or a foreign right whose basis is "Informal or oral understanding" | These are the forms SC-1 names. A written contract, agreement, grant, licence or similar row is not taken as answering SC-1, which asks about arrangements alongside the recorded structure; such rows already make Q5 Yes (Q5-D1). The tool's own reading. | S01 Q5; S01 Definitions "Arrangement", "Understanding" [sf328.md §3, §5] |
| SC-2 | a foreign right of kind "Veto or consent over decisions", waived or not (I-7) | It is the fact SC-2 asks about. | S01 Q4; S01 Instructions Q4 NOTE [sf328.md §3, §4]; OD-5 |
| SC-3 | a person whose roles include observer (L3) and who has at least one of: `foreignRole` filled (a position with, or consultant or representative for, a foreign person); `foreignRoleParty` filled (the foreign person so served, named); `appointedByForeign` true (a foreign person can appoint or remove the observer now, 2.3, R-10); `reportsToForeign` true (the observer takes direction from, or needs the approval of, a foreign person) | Owner decision OD-17 ("record wins" for SC-3). Each field records a tie that SC-3's own words name: a person "appointed by or acting for" a foreign person. `foreignRole` and `foreignRoleParty` are the fields Q8 uses for holding a position with, or representing, a foreign person. The record does not show whether the observer could affect decisions, which SC-3 also asks; the owner decided that the record wins regardless. Not used: an L2 observer or attendance right, which shows a right to attend, not who attends or for whom; and a non-U.S. citizenship with no recorded tie (both DQ-9). At the build review SC-3 had no test (OD-4, G11); re-check 2026-12-13 (R-8): this test. Which fields show the tie is the architect's application of OD-17 | Product safeguard (OD-17); S01 Q8 (the words of `foreignRole`) [sf328.md §3]; S01 Definitions "Influence" [sf328.md §5]; no source addresses observers (foci_sources.md G11, OQ-6) |
| SC-4 | an owner with `nominee` true | The owners table lists foreign persons only (DATA-04), so the row records a holding held by a nominee or proxy in that table. A foreign elect, appoint or binding-authority right reflects a Yes but does not show a nominee, so it is not used here. The tool's own reading. | S01 Q1; S01 Definitions "Beneficial Owner", "Nominee Share", "Proxy" [sf328.md §5] |
| SC-5 | no test | Debt, revenue and arrangements show foreign financial ties, not that the entity needs them to operate. Q5, Q6 and Q7 already decide their own answers. A No stands. | S01 Q6, Q7 [sf328.md §3] |
| SC-6 | a person with `reportsToForeign` true | It is the fact SC-6 asks about. `foreignRole` (a position with a foreign person) is Q8's fact, not a reporting line. | S01 Q4 [sf328.md §3] |
| SC-7 | no test | Whether control is kept in a new form is a judgment about the scenario that recorded data cannot show. A No stands. | S05 Encl. 3 para 3.a [reg_117_foci.md §1] |
| SC-8 | an owner with `contingent` or `pctOnExercise` filled, or a debt with `convertible` true or `conversionPct` filled | It is the fact SC-8 asks about (the same data as the SC-8 reflection). | S01 Q1 (I-10); S01 Instructions Q6 [sf328.md §3, §4] |

**How it is computed and read.**
- `substanceCheck(record, scenario)` adds, for each question, `contradicted`: true when the answer that counts (the check is current) is No and the test holds on the applied scenario state. It also gives the rows that show it. It is null for SC-5 and SC-7 (and was null for SC-3 until OD-17).
- A contradicted question sets `blocksNegated` and `blocksAdoption`, with a reason naming the question and the rows.
- Section 5, step 2 reads `blocksNegated`, so a contradicted No blocks Negated exactly as a Yes does. A stale or unconfirmed check gives Incomplete first (step 1), as before.
- SC-10 (Error) fires for each contradicted question, so the result is provisional and adoption is refused.
- The 117.11(b)(8) status (3.4) still reads the answers as given: OD-14 changes the outcome, not the factor list.
- Since adoption requires no open Error, an adopted snapshot never holds a contradicted answer.

**Message.** The message states the fact and never says which answer to give. For example: "SC-4 is answered No, and the record shows a holding held by a nominee or proxy (owner 'Example Holdco'). The record decides: SC-4 counts as Yes for the outcome, and adoption is blocked while the answer and the record disagree." The user may correct the answer or the record; the tool does not say which. For SC-3 the fact reads "an observer tied to a foreign person (a position with or representation of one, a foreign power to appoint or remove the observer, or a reporting line to one)", followed by the person.

**SC-3 after OD-17: what reconciling involves** (re-check 2026-12-13). This follows from two owner decisions together and is not a new rule. A Yes on SC-3 brings in SC-03 (Error, approved at Gate 1 under OD-4), which needs an observer right recorded in L2 and Q4 or Q9 Yes. So a scenario whose record keeps an observer with one of the ties above can be adopted only with Q4 or Q9 Yes, or after the record itself changes. No message points to either path: the SC-10 and SC-03 messages each state only their own fact. DQ-9 asks the owner to confirm the effect.

---

## 7. Instrument tier indication

### 7.1 Principle

Part 117 contains no numeric thresholds for choosing an instrument; selection language is permissive and the CSA decides [reg_117_foci.md §4; S03 §117.11(d)(2)]. DoDM V2 says its descriptions are not criteria mandating selection and DSS may reject or modify any plan [S05 Encl. 3 para 3.d(3)]. The tool therefore derives the tier only from the qualitative triggers in 117.11(d)(2), using facts the user records. The only number it uses beyond the form's own thresholds is "more than 50% of the vote", taken from the 117.3(b) definition of parent (I-2). Wherever that number decides a tier, the result says: "The tool reads more than 50% of the vote as effective ownership or control, from the 32 CFR 117.3(b) definition of parent. No source defines 'effectively owns or controls'." No other numeric heuristic is used (OD-3).

### 7.2 Facts

| Fact | True when |
|---|---|
| MAJ (effectively owns or controls) | one foreign owner or one `affiliateGroup` holds more than 50% of the vote; or a parent is foreign or foreign-controlled; or foreign elect/appoint rights cover more than half of `board.votingSeats` |
| REP (entitled to board representation) | a foreign right of kind Elect or appoint directors exists; or a person with role director has `appointedByForeign` true (Q4-D7 for a director) |
| CTRL (other control) | a foreign right of kind Veto or consent, Binding authority, Appoint or remove officers or managers, Remove directors, or Other power; a debt with `controlCovenant`; a person with `reportsToForeign`; re-check 2026-12-13 (OD-16): a person in a management position without role director who has `appointedByForeign` true (Q4-D7 for that person) |
| AGG | all foreign voting together exceeds 50% without one holder or group doing so |
| OWN | Q1 is Yes (including through Q1-D4, a right on exercise) |

Build review 2026-12-13 (M-2, OD-13): at Gate 1 a foreign-appointed director with every item No gave T0, because step 1 below ("no item Yes") came first and REP could never take effect. Q4-D7 now makes Q4 Yes for that director, so step 1 no longer applies and step 3 gives T3, or up to T4 when CTRL, AGG or a blank `votingSeats` applies. (OD-15): OWN now also covers a Q1 Yes from a right on exercise, which gives step 4 when nothing above it applies. Whether a right that would give more than 50% of the vote on exercise counts toward MAJ is not decided (DQ-7).

Re-check 2026-12-13 (OD-16). Q4-D7 now also makes Q4 Yes for an officer, manager, committee member or other person in a management position whom a foreign person can appoint or remove. Such a person gives CTRL, not REP: REP is board representation [S03 §117.11(d)(2)(ii)], and the power to appoint or remove officers or managers is already a CTRL right kind. The same fact recorded on the person therefore gives the same tier as the matching right: with nothing else foreign, step 5, T1 to T4. A director whose appointment power is recorded gives REP only, not CTRL as well, so OD-13's result (T3, or to T4 when `votingSeats` is blank) is unchanged. Matching the right kind is the architect's application of OD-16.

### 7.3 Derivation (first match)

| Step | Condition | low | high | Basis |
|---|---|---|---|---|
| 1 | no item Yes | T0 none | T0 | TIER-01 |
| 2 | MAJ | T4 | T4 | 117.11(d)(2)(iii)-(iv) |
| 3 | REP | T3 | T4 if CTRL, AGG or `votingSeats` blank; else T3 | 117.11(d)(2)(ii) |
| 4 | OWN | T2 | T4 if CTRL or AGG; else T2 | 117.11(d)(2)(i) |
| 5 | CTRL | T1 | T4 | 117.11(d)(1), (a)(7) |
| 6 | otherwise | T1 | T1 | 117.11(d)(1) |

Labels: T0 "No instrument indicated"; T1 "Positive measures (32 CFR 117.11(d)(1))"; T2 "Board resolution"; T3 "Security control agreement"; T4 "Special security agreement, voting trust or proxy agreement". A range reads: "[low]; or up to [high] if DCSA finds that the foreign interest effectively owns or controls the entity" (TIER-06). Overlay notes TIER-07 to TIER-10 and KMP-04 follow. The tool never chooses among SSA, VT and PA.

Every tier display carries: "Indication only. 32 CFR 117.11 sets no numeric thresholds for choosing an instrument; DCSA decides and may require a different or additional measure."

### 7.4 Cost slot

A constant `COST_INDICATIONS = []`. An entry must have `{instrument, figure, source: {id, title, date, pinpoint}}` with every field filled, or the renderer drops it and a test fails (T7). With the list empty, the result shows TIER-11: "No cost figure is shown: no citable source was found." Adding a figure later requires a research entry first.

---

## 8. Reporting warnings (cleared) and eligibility notes (uncleared)

Rules REP-01 to REP-13 and ELIG-01, ELIG-02 in rules.md. Shown in a "Reporting" panel on the scenario result, for draft and adopted scenarios alike (REP-06 matters most before anything is final).

**Cleared entities.** Triggers come only from 117.8(c)(7) and the sources around it:
- ownership or control changes, (c)(7)(i): REP-01;
- operating name or address, (c)(7)(ii): REP-02;
- KMP information, (c)(7)(iii): REP-03;
- any SF 328 answer change, as a likely material change reported by updated SF 328 per CSA-provided guidance, (c)(7)(v): REP-04; FOCI facts changing without an answer changing: REP-05 (materiality undefined, OD-2);
- discussions that may reasonably lead to effective foreign ownership or control, (c)(7)(v), and notice of negotiations, 117.11(c)(2): REP-06, with closing before mitigation, S05 3.b(4): REP-07;
- context notes: REP-08 (no day count), REP-09 (subcontractors), REP-10 (existing mitigation), REP-11 (highest cleared entity), REP-12 (CFIUS), REP-13 (Schedule 13D conflict).

**No deadline is ever shown.** REP-08 always accompanies the panel. A test fails if any reporting text contains a number followed by "day" (T9).

**Uncleared entities.** No 117.8(c)(7) warnings. ELIG-01 explains 117.11(a)(3) when an in-process entity has any Yes; ELIG-02 states that the sources do not cover updating a submitted SF 328 while in process (DQ-1).

---

## 9. Required statements and disclaimer

Constants, rendered verbatim (text set with `textContent` or `esc()`), never editable:

1. **DCSA decides.** "DCSA decides whether this entity is under foreign ownership, control or influence and what measures it requires. The outcome and instrument tier shown here are indications, not determinations." [S03 §117.11(c)(1); S05 Encl. 3 para 3.d(3)]
2. **18 U.S.C. 1001.** "The SF 328 is certified under 18 U.S.C. 1001: a knowingly false, incomplete or misleading statement is a criminal offense." [S01 PENALTY NOTICE]
3. **Adopted structure.** "SF 328 answers must reflect the structure actually adopted, not a proposed or modeled one." [S01 CERTIFICATION; product safeguard]

**Disclaimer** (adapted from the SF 328 tool's notice): "Drafting aid only. Not affiliated with, endorsed by or approved by DCSA or any U.S. Government agency. The SF 328, its instructions and 32 CFR Part 117 control. Not legal advice. Everything stays in this browser on this computer; nothing is sent anywhere. Not accredited for classified processing: do not enter classified information."

**Where.** Statements 1 to 3 and the disclaimer appear on: the baseline evaluation, every scenario result, the comparison view, the printed report, the adoption dialog, the export dialog, and inside the exported JSON (`evaluation.statements`). The disclaimer also appears on the dashboard. A test checks each view (T8).

---

## 10. JSON export for the SF 328 tool

### 10.1 Gating

The export button exists only on an Adopted scenario. `exportScenario()` independently refuses unless all hold: status is adopted; `adoption.date` is a valid date not after today; `attest.confirmed` is true with `byName` and `byTitle`; the snapshot has no open Error findings and no Undetermined item. It reads only `adoption.snapshot`, never the live record. Each refusal names its reason (T11).

Build review 2026-12-13 adds two refusals:
- `adoption.date` is earlier than the snapshot state's `asOf`, when that is a valid date (DATA-02, m-3).
- The ten items re-derived from `snapshot.state` differ from `snapshot.evaluation.items` (m-1). The snapshot's SHA-256 in a backup is only a damage check, so a hand-edited or crafted snapshot must not export answers its own state contradicts.

Re-check 2026-12-13 changes one refusal, adds two and records two related points:
- **Re-derivation compares IDs, not text** (R-4). For each item key (1, 2, 3, 4, 5, 6, 7a, 7b, 8, 9), the comparison is the answer and the sorted list of the reasons' (rule ID, finding key) pairs. Message text is not compared. A later release that only rewords a derivation message then does not refuse an older adoption. A changed key scheme, or a new derivation that fires on the old state, still refuses it. That fails closed: the user reopens and adopts again.
- **The baseline date is required** (ADP-06, R-9). Export refuses when the snapshot state's `asOf` is blank, and DATA-02 when it is not a valid date. The m-3 refusal above then always has a date to compare with.
- **An unreadable snapshot** (OD-18). Export refuses when the snapshot cannot be read by this release, naming the reason (2.7). Nothing from it is exported.
- **The baseline-hash comparison** behind ADP-04 uses the canonical form of 2.7 (R-3). ADP-04 is a Warning and does not refuse export.
- **ADP-06 is an Error on the adoption, like ADP-01.** The adopt dialog lists it among the open errors, and export refuses independently. This is the same pattern 10.1 already uses for the adoption date and the attestation.

### 10.2 Envelope (format version 1)

```
{ format: "foci-prep-sf328-handoff", formatVersion: 1,
  producer: { product: "FOCI Prep Tool", release },
  created,                                   // ISO timestamp
  payload: {
    formEdition: "SF 328 (Rev. 7/2026)",
    entity:   { legalName, cage },
    scenario: { id, name, adoption: { date, attest: { textVersion, text, byName, byTitle, at } } },
    evaluation: { answers, baselineAnswers, changed, reasons, substanceCheck, outcome, tier,
                  factors, reportingFindings, reasonHint, changeSummary, statements, researchBasis },
    sf328Record: { ...10.3 } },
  sha256 }                                   // SHA-256 of JSON.stringify(payload)
```

The hash follows the SF 328 tool's backup rule (hash of `JSON.stringify` of the parsed content): it detects damage, not deliberate edits or authorship, because anyone who edits the file can recompute it (build review 2026-12-13, m-4: the earlier text said it detects hand edits). `reasonHint` is `initial` for uncleared entities and `material` for cleared ones; `changeSummary` lists each op's lever, action and note plus each changed item. Neither is placed into the SF 328 record; the importer offers them.

`substanceCheck.questions[]` carries, for each question: id, rule, answer, note, `reflected` and `contradicted` (true, false, or null where the question has no record test). Re-check 2026-12-13 (R-5): `contradicted` is added for the Gate 3 importer (10.4 item 10). A genuine export never holds `contradicted` true, because SC-10 blocks adoption while any No is contradicted.

### 10.3 Field mapping to the SF 328 tool (`blankRecord()`, `SCHEMA_VERSION` 1)

| SF 328 tool field | From the adopted snapshot |
|---|---|
| org.legalName, cage, address, orgType, publiclyTraded, fyEnd, natureOfBusiness | entity fields of the same names |
| org.csa | "DCSA" (the SF 328 tool's default) |
| submission.reason, consolidated, changeExplanation | left blank or false; the importer asks (hint and summary in `evaluation`) |
| submission.covered[] | cleared subsidiaries (affiliates, relation Subsidiary) and cleared segments: {name, cage, relation: Subsidiary, Branch office or Division} |
| submission.priorDate | entity.lastSf328Date |
| answers | the ten items as 'yes' or 'no' (keys 1, 2, 3, 4, 5, 6, 7a, 7b, 8, 9) |
| owners[] | foreign owners and foreign or foreign-controlled parents: {name, kind, country: effective country (2.4), pctEquity, pctVoting, indirect, rights} (rights true when a foreign right of kind elect, appoint, remove, veto, binding or other power has a holder whose normalized name matches) |
| holdings[] | affiliates organized abroad: {name, country, address, pct: pctOwned, owner, mgmtOwned: false, mgmtDetail: '', jv, purpose, controlling, techShare}. Build review 2026-12-13 (N-9): `country` is the affiliate's own `country`, where it is organized, not the effective country. The Q2 instructions ask each foreign interest's "country of registration" [S01 Instructions Q2; sf328.md §4], and Q2-D1 tests that same field. Affiliates under 10% stay in the list: no source limits the list, and listing more does not understate |
| mgmtForeign[] | foreign persons in management positions: {name, title, roles (role names joined), citizenship, immigration, status: clearance, ties: ''} |
| controls[] | foreign rights except observer and information rights, plus one row per `reportsToForeign` person: {person, title: '', citizenship: effective country, authority (kind and decisions), basis, consent: acts, consentForeign}. Basis map: Debt covenant to "Contract, side letter or investor rights"; Informal or oral understanding to "Other" with the authority text prefixed "Informal or oral understanding:". Build review 2026-12-13: the `reportsToForeign` row is {person: reportsToParty, title: '', citizenship: reportsToCountry, authority: "Takes direction from, or needs the approval of, this foreign person: [name, title]", basis: Other, consent: '', consentForeign: false} (m-5; at Gate 1 its citizenship was blank). One row is added per person for whom both Q4-D7 and Q4-01 fire (a foreign-appointed director with no foreign elect or appoint right recorded): {person: appointedBy, title: '', citizenship: appointedByCountry, authority: "Appointed a member of the governing body: [name, title]", basis: Other, consent: '', consentForeign: false} (OD-13). Without it, a Q4 Yes from Q4-D7 alone would export with no control row. Q4-03 warns when the party or its country is blank. Re-check 2026-12-13 (OD-16, R-10): the row is added for any person in a management position for whom Q4-D7 and Q4-01 both fire, and its authority reads "Holds the power to appoint or remove this person ([role names joined]): [name, title]", for example "Holds the power to appoint or remove this person (officer or executive): [name, title]". The wording names the position and states present power, as Q4-D7 now does |
| arrangements[] | L9 rows, plus one row each for contract-based rights, debts and revenue sources, so a derived Q5 Yes is supported: {party, country, address, nature, pctIncome, tech, sensitive, exportCtl, usgSupplier, usgDetail, substantial} |
| debts[] | L7 rows: {creditor, country, kind, amount, collateral, convertible, conversionPct, inDefault, controlCovenant} |
| revenue | the revenue used for Q7: {fiscalYear, totalForeignPct, sources[{name, country, address, pct, nature}]} |
| individuals[] | people in a management position (any role other than observer only) with `foreignRole`, the same set that makes Q8 Yes: {name, title, citizenship, immigration, status, foreignInterest: foreignRoleParty, foreignAddress, jobForeign: foreignRole}; other statement fields blank (OD-6) |
| explain['9'] | the user's own `otherFactors` descriptions, one per line |
| explain['5'] | only when Q5 is Yes solely through Q5-D5 (joint-venture technology sharing), so no arrangement row exists: a factual statement built from the recorded joint-venture facts (party, country, technology shared), never advice. Added in build slice S11 after the S10 cross-tool run showed the SF 328 tool's Q5-05 warning |
| explain['1'] | Build review 2026-12-13 (OD-15). Filled only when Q1 is Yes solely through Q1-D4 (a right on exercise), so the `owners[]` rows show holdings under 5% and nothing in the record says why Q1 is Yes. It is a factual statement built from the recorded rights (holder, effective country, the right as described in `contingent`, the percentage on exercise), never advice. No `explain` key other than 9, 5 and 1 is filled |
| not exported | id, status, created, updated, `explain` keys other than 9, 5 and 1, addressed, docs, financials, remarks, cert, dismissed, audit; rows carry no ids |
| all rows | every `country` or `citizenship` field carries the effective country (2.4), except `holdings[].country` (N-9, above) and the party countries in `controls[]` rows built from people (`reportsToCountry`, `appointedByCountry`), which the user enters under the same convention (2.3) |

Fields with no SF 328 counterpart (for example debt `role`, `heldAt`, observer rights) are not put into `sf328Record`; they appear in `evaluation.reasons` where they decided an answer.

### 10.4 What the SF 328 tool's importer will need (Gate 3, not built now)

1. Accept only `format` "foci-prep-sf328-handoff", `formatVersion` 1; refuse a different `formEdition` from its own `FORM_EDITION`.
2. Recompute the SHA-256 over `payload` and refuse a mismatch before showing anything (its `readBackup()` pattern).
3. Refuse a payload without `scenario.adoption.date` and `attest`, as defence in depth.
4. Pass `sf328Record` through `stripBad()` and `normalizeRecord()`, then assign a new id.
5. Create a **draft** record: status draft, certification blank, never signed; audit entry "Imported from FOCI Prep Tool, scenario [id], adopted [date]".
6. Before import, show the adoption date, the changed answers, the substance-check result and the three statements, and ask for confirmation.
7. Ask for the submission reason, offering `reasonHint`, and offer `changeSummary` as the start of the material-change explanation.
8. Let its own rules re-check everything; the import adds no rule exemptions.
9. Build review 2026-12-13 (M-6, DQ-8): the SF 328 tool's own 100% check (its Q1-04, read in sf328-ref) adds every owner row, indirect rows included. This tool exports Intermediate and Ultimate parents as indirect owner rows carrying their `pctOfEntity`, so a normal two-tier chain at 100% totals 200% there and trips that check after import. The fix belongs to the SF 328 tool at Gate 3: add direct rows only, as DATA-03 here now does. This tool does not alter the figures it exports to avoid it.
10. Re-check 2026-12-13 (R-5): refuse a payload in which any `substanceCheck` question has `contradicted` true, as defence in depth. A genuine export never holds one (10.2).

---

## 11. Security posture

Reuses the SF 328 tool's posture [`02_DOCS/SF328_Tool_Security_Fact_Sheet.md`], simplified because there is no PDF library and no embedded form.

- **One offline HTML file**, one inline `<script>` block, no third-party code, no remote fonts, scripts, images or links (citations are plain text, never hyperlinks).
- **CSP, hash-based** (build review 2026-12-13, B-1; supersedes the Gate 1 posture). The source carries the pinned template, and the build writes in the SHA-256 of the single inline script block:
  `default-src 'none'; script-src 'sha256-<hash of the one script block>'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'`.
  - `build_release.py` computes the hash, refuses `'unsafe-inline'` in `script-src`, and its `--check` re-derives the hash from the committed release.
  - The demo, which adds the fictitious seed as a second inline block, lists both hashes (application first), built by `make_demo.py`.
  - No `'unsafe-eval'`, no `'unsafe-inline'` for scripts, and **no inline event-handler attributes** anywhere: with a hash-only `script-src`, the browser refuses any injected handler or script.
  - At Gate 1 the CSP was identical to the SF 328 tool's, with `script-src 'unsafe-inline'`. The build review showed that this let a crafted backup run an injected handler (B-1).
- **What the CSP does not cover.** CSP does not govern top-level navigation. So the defence against data leaving by navigation is that no injected script can run: the hash-only `script-src`, escaping and snapshot normalization (below). The CSP blocks fetches and resource loads; it is not a blanket "no request" guarantee (m-4).
- **No dynamic code**: no `eval`, `new Function`, string `setTimeout`/`setInterval`, `import()`, service worker, or network API (`fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `EventSource`, `importScripts`). Tested in the source (T1) and in a real browser (T14).
- **Escaping**: all user text reaches the page through `esc()` or `textContent`; dialogs use the SF 328 tool's `uiConfirm`/`uiPrompt`, which set `textContent`; buttons use `data-act` attributes with delegated listeners. There are no inline handlers at all. Build review 2026-12-13 (B-1, m-2): this covers internal fields too, not only text fields. Everything read from storage or an imported backup is escaped or normalized before rendering, including a frozen snapshot's factor numbers, answers, classes, diff entries, row ids and finding keys. On load the snapshot is normalized: factor numbers are coerced to integers, classes, answers and change values are restricted to their known sets, and any missing or short array falls back to a safe default. Re-check 2026-12-13 (OD-18): the normalized copy exists only in memory, and storage keeps the snapshot exactly as stored (2.7). A snapshot that cannot be normalized is never rendered: no value from it reaches any view.
- **What escaping still guards** (re-check 2026-12-13, regression note). `style-src 'unsafe-inline'` stays, because a few elements carry style attributes. Markup that escaped could therefore restyle the page, for example to hide a statement, though it could load nothing. Escaping is the control for that.
- **Storage**: IndexedDB `foci_prep_tool`, store `records`, with the SF 328 tool's `localStorage` fallback and its notice in About. Settings in `localStorage`. Not encrypted (OD-10). Re-check 2026-12-13 (OD-18): a save never rewrites a frozen snapshot; it writes it exactly as it was read (2.7).
- **Backup and restore**: format `foci-prep-tool-backup`, with record count and SHA-256, refused on mismatch before anything is shown; newer-replaces-older merge; `stripBad()` and `normalizeRecord()` on every imported record. All reused from the SF 328 tool. New: files over 20 MB are refused before parsing. New since the build review (B-1): a file holding any snapshot this release cannot read is refused whole, naming it, before anything is shown or stored. Re-check 2026-12-13 (OD-18): a backup writes each snapshot exactly as stored; when one is unreadable, the user chooses a full backup, which this release cannot import, or a backup without those records, which it can (2.7).
- **Exports** are written only on the user's click, through the SF 328 tool's `downloadBytes()`. ADP-05 reminds that a filled SF 328 is CUI [S01 header].
- **Printing** uses `window.print()` with a print stylesheet; no PDF code.

---

## 12. UI flow

Layout and components follow the SF 328 tool: dashboard cards, a step bar, a findings panel beside each step, toast, modal dialogs, light and dark themes.

1. **Dashboard.** Disclaimer banner; entity cards (name, clearance status, scenario count, error and warning chips, adopted scenarios); New entity; Full backup; Import backup; Settings. Re-check 2026-12-13 (OD-18): when any stored snapshot is unreadable by this release, Full backup first shows the three-way choice of 2.7.
2. **Entity: baseline steps.** Profile, then L1, L2, L3, L4, L5, L6, L7, L8, L9, Other factors. Each step has its tables, a completeness checkbox (2.5) and the findings panel.
3. **Baseline evaluation.** The ten items with answers and reasons, tier indication, 117.11(b) factors, findings, statements and disclaimer. No outcome class (that needs a scenario).
4. **Scenarios list.** Creation order only; New scenario; each card shows status, and may show class and tier (never sorted or highlighted by them). Build review 2026-12-13 (M-5): a card that shows the class shows its definition, and for Negated the Negated sentence, beside it (section 5). A card that shows the tier shows the tier notice (7.3). Re-check 2026-12-13 (OD-18): the card of an adopted scenario whose snapshot this release cannot read says so, with the reason, and shows no class or tier from it.
5. **Scenario: Changes.** For each lever, the baseline rows with Change and Remove, and Add. The resulting row shows added, changed or removed markers and the user's note.
6. **Scenario: Substance check.** SC-1 to SC-8, each with Yes, No, Unsure and a note; a Confirm button records the revision; a stale banner after any change. Build review 2026-12-13 (OD-14): beside a No that the record contradicts, the SC-10 message and the rows that show it (6.1).
7. **Scenario: Result.** Required statements first; outcome class and its definition; the ten-item diff table; remaining 117.11(b) factors; tier indication with the cost line; Reporting panel; findings; disclaimer. Actions: Print report, Mark adopted, Export (adopted only), Reopen as draft (adopted only), Set aside. Re-check 2026-12-13 (OD-18): for an unreadable snapshot, the result page opens with "The frozen snapshot of this adoption cannot be read by this release: [reason]". Any figures shown are evaluated live and labelled as not the adopted result. Export and Start next baseline are refused with the reason. Reopen's confirmation says that the snapshot will be discarded and that a backup made before reopening still holds it.
8. **Compare.** Baseline and each scenario in columns (creation order): ten items, class, tier.
9. **Adopt dialog.** Adoption date; the attestation text with a checkbox; name; title; statements. Refuses while errors are open, naming them.
10. **Export dialog.** What will be exported, ADP-05, statements; download.
11. **Start next baseline** from an adopted scenario (2.8).
12. **Settings and About.** Theme, release, form edition, storage mode, and the research basis: date, library release, and that DCSA web pages were read on 2026-12-13 (G1 resolved) and the limits of that reading. Build review 2026-12-13 (m-4): no layout setting was built, so "layout" is removed here.

---

## 13. Build layout and release pipeline

Mirrors `sf328-ref` so the same verification habits apply.

```
01_TOOL/
  src/foci_app.html            application source (the only source)
  build_release.py             src -> FOCI_Prep_Tool_vX.Y.Z.HTM, reproducible; --check
  FOCI_Prep_Tool_vX.Y.Z.HTM    release (built, committed)
  demo_seed.html, ..._DEMO.HTM fictitious demo records (later slice)
  foci_regression.js           jsdom + fake-indexeddb suite
  browser_smoke.js             headless Chrome or Edge
  RUN_TESTS.md, CHANGELOG.md
02_DOCS/
  FOCI_Rule_Catalog.md         generated from the build (make_rule_catalog.py, dump_rules.js)
  user manual, security fact sheet (later slice)
docs/  DESIGN.md, design/rules.md, research/, reviews/, ORCHESTRATION_LOG.md
.github/workflows/verify.yml   (later; pushing it needs Gate 2)
package.json                   dev only: jsdom 29.1.1, fake-indexeddb 6.2.5 (sf328-ref pins)
```

`build_release.py` (adapted from sf328-ref): refuses CR line endings; requires `RELEASE_VERSION` to match `<title>` and the header label; requires the CSP meta in the source to equal the pinned template; refuses a second script block, `<script src`, `href="http`, `url(http` and `@import`; writes the release byte-for-byte reproducibly; `--check` rebuilds in memory and compares. Build review 2026-12-13 (B-1): the only computed value is the SHA-256 of the one script block, which the build writes into `script-src` in place of the template's marker. It refuses `'unsafe-inline'` in `script-src`, and `--check` re-derives the hash from the committed release. `make_demo.py` adds the seed block's hash after the application's (section 11).

Reused CI steps (later): syntax-check every script block (`check_scripts.py`), `build_release.py --check`, the regression suite, the browser smoke test, the rule catalog matches the build, and the catalog's IDs and severities match `docs/design/rules.md`. Release with a build-provenance attestation, as sf328-ref does, only after Gate 2. Built for v0.1.1 (2026-12-24): `.github/workflows/release.yml`, with the staging rules in `01_TOOL/package_release.py` and the procedure in `SETUP.md`.

**Action pins** (build review 2026-12-13, m-6; re-check 2026-12-13).
- Every `uses:` in `.github/workflows/` names its action by the full 40-character commit SHA, with the tag in a trailing comment, for example `uses: actions/checkout@<40-hex SHA> # v7`. A tag or branch alone is refused, by T15.
- The SHA is the commit the tag names when the pin is made, looked up from the action's own repository. The build agents work offline, so the owner or a networked agent does the lookup. A SHA is never guessed or filled from memory.
- This is required before the workflow is pushed (Gate 2). It departs deliberately from the reused pattern: the SF 328 tool pins by major-version tag.

---

## 14. Test plan

Harness reused from `sf328_regression.js`: load the built file in jsdom with fake-indexeddb and Node's Web Crypto injected before parse; `t`/`ta` with timeouts; drive the UI with real events; PASS/FAIL count and exit code; the tested file's SHA-256 printed first. Fixtures use only fictitious data. A clean fixture passes every Error rule; each case changes one thing.

| # | Area | Must cover |
|---|---|---|
| T1 | Shipped file | one script block; CSP equals the pinned string; no `eval`, `new Function`, string timers, `import()`, network API or external URL; version agrees with name. Build review 2026-12-13 (B-1): the CSP equals the pinned template with `script-src` carrying the SHA-256 of the one script block and no `'unsafe-inline'`; the demo's CSP carries the application's hash and the seed's; the source has no inline event-handler attribute |
| T2 | Rule table | unique IDs; every rule has severity, title, why and reference; none throws on a blank record; build IDs and severities equal `docs/design/rules.md`. Build review 2026-12-13: the six new IDs (Q1-D4, Q1-05, Q4-D7, Q4-03, DATA-06, SC-10) are in the build. Re-check 2026-12-13: ADP-06 and DATA-07 are in the build, and the changed titles, reasons and references of Q4-D7, Q4-01, Q4-03 and DATA-02 equal rules.md |
| T3 | Every rule | fires on its case **and** does not fire on the clean fixture (one positive and one negative case per rule). Build review 2026-12-13: cases for the six new rules and for the changed triggers of DATA-02, DATA-03, Q1-03, SC-06 and SC-08. Q4-D6 fires for a person with no management role (N-1). DATA-06 fires on a parent and owner row with the same name and different voting figures, and not when the figures agree or one is blank (N-7). Q4-03 fires on a blank `reportsToParty`, `reportsToCountry`, `appointedBy` or `appointedByCountry` (m-5). Re-check 2026-12-13 (OD-16): Q4-D7 fires for a person appointed by a foreign person in each management role (director, committee, officer, manager, SMO, FSO, ITPSO, other KMP), one case per role, and does not fire for an observer only, while Q4-01 does. These positive cases replace the build review's negative cases for officer, manager and committee member (re-check, "What the tests do not cover"). Q4-03 fires for an officer as for a director, and not for an observer only. (R-2): DATA-07 fires on each placeholder field of 2.4 and not on a real country. (R-9): ADP-06 fires on a candidate adoption with a blank baseline `asOf` and not once it is entered; DATA-02 fires on a baseline `asOf` after today, on that field. (OD-17): SC-10 fires for SC-3 on each of the four ties of 6.1 |
| T4 | Boundaries | 4.99/5 (Q1, Q7a); 9.99/10 (Q2); 14.99/15 (Q7b); 50/50.01 voting (Q4-D4, MAJ); dual national; same country versus different countries; affiliated group; foreign-controlled U.S. entity; U.S.-organized affiliate for Q2. Build review 2026-12-13: `pctOnExercise` 4.99/5 (Q1-D4); a same-country group reaching 5 only on exercise (Q1-D4 aggregate); a blank owner country with the test sum at 4.99/5 (M-3). DATA-03: a two-tier chain with Immediate 100 and Ultimate 100 raises nothing, two Immediate parents at 60 raise the error, and an indirect owner row is not added (M-6). Adoption date equal to the baseline `asOf` is accepted, and one day earlier is refused (m-3). Re-check 2026-12-13 (R-9): a blank baseline `asOf` refuses adoption (ADP-06), replacing the build-review case that accepted any past adoption date with a blank `asOf`. A baseline `asOf` of today is accepted and tomorrow raises DATA-02 on the baseline field, with no adoption-date finding while it does. (R-6): the `pctOnExercise` label and hint read as in 2.3 |
| T5 | Engine | each op type; order; orphans (ADP-03); whitelist refuses other paths and prototype keys; baseline unchanged after apply; Undetermined from unconfirmed areas and blank inputs; Yes wins over Undetermined; projected revenue leaves Q7 alone; actual revenue for a new fiscal year changes it; a waived right still counts; moving `heldAt` changes nothing. Build review 2026-12-13 (M-3): the P13 fixture (one owner at 3% with a blank country plus a Ruritania owner at 3%) gives Q1 Undetermined with a cause, not No. One blank-country owner at 3% alone gives No. Two blank-country owners at 3% each give Undetermined. A Q1 derivation elsewhere gives Yes (Yes wins). (OD-15): a `contingent` right with blank `pctOnExercise` gives Q1 Undetermined. (OD-13): a foreign-appointed director alone gives Q4 Yes. The new person fields are accepted by `update`. Re-check 2026-12-13 (OD-16): an officer, a manager and a committee member, each appointed by a foreign person and alone, give Q4 Yes. (R-2): each placeholder of 2.4, in upper, lower and mixed case and with surrounding spaces, gives the same result as a blank. The P13 fixture with "Unknown" in place of the blank gives Q1 Undetermined with Q1-05 and DATA-07. Two owners with "Unknown" at 3% each form no same-country group, and Q1 is Undetermined. A director with citizenship "Foreign" gives Q3 Undetermined and DATA-05. A parent with country "TBD" gives Q1 and Q4 Undetermined, not Yes. "Ruritania" and "Ruritania (TBD)" are not placeholders. (R-10): the `appointedByForeign`, `appointedBy` and `appointedByCountry` labels and hint read as in 2.3 |
| T6 | Outcome | every step of section 5; each SC question's Yes alone blocks Negated; Unsure blocks Negated; a stale check gives Incomplete; an added item gives Adds even with removals; a tier-only drop gives Reduced; provisional label with open errors. Build review 2026-12-13 (M-1, OD-14): for each of SC-1, SC-2, SC-4, SC-6 and SC-8, a No contradicted by its record test (6.1) alone blocks Negated and raises SC-10. P2 (a 3% owner whose warrant reaches 20%, SC-8 No) is not Negated, and Q1 is Yes through Q1-D4. P3 (a 3% nominee for a named foreign beneficial owner, SC-4 No) is not Negated, and SC-10 blocks adoption. A No on SC-5 or SC-7 stands, whatever the record. (M-4): P6 (SC-6 Yes with `foreignRole` only on an observer, Q4 and Q8 No) raises SC-06; `reportsToForeign` on any person, or `foreignRole` on a manager, reflects it. Re-check 2026-12-13 (OD-17, R-8): an observer with each one of `foreignRole`, `foreignRoleParty`, `appointedByForeign` or `reportsToForeign`, and SC-3 No, is not Negated, raises SC-10 and refuses adoption. This includes the R-8 probe: a Ruritanian observer for a fund whose holding the scenario removes, with every other SC No. A scenario that removes the observer, or a record with none of the four ties, lets the SC-3 No stand. So does a non-U.S. citizenship with no tie, or an L2 observer right alone (DQ-9). With SC-3 Yes, SC-03 still needs an L2 observer right and Q4 or Q9 Yes (6.1) |
| T7 | Tier | each row of 7.3 and each range; overlays TIER-07 to TIER-10; cost slot empty shows TIER-11; an uncited cost entry is dropped and fails. Build review 2026-12-13 (M-2): P4 (a U.S. director with `appointedByForeign` and nothing else foreign) gives Q4 Yes, REP and step 3. That is T3, or the range to T4 when `votingSeats` is blank, never T0 or Negated. (OD-15): a warrant-only foreign holder reaching 5% gives OWN and step 4. Re-check 2026-12-13 (OD-16): P4b (a U.S. officer whom a foreign person can appoint or remove, nothing else foreign) gives Q4 Yes, CTRL and step 5, T1 to T4, never T0 or Negated. A director who is also an officer gives REP and step 3, unchanged from P4 |
| T8 | Statements | the three statements and the disclaimer, verbatim, on every view listed in section 9 and in the export JSON. Build review 2026-12-13 (M-5): every class label carries its definition, and Negated its sentence, on the scenarios list (if it shows the class), the comparison view and the export dialog as well as the result and print views |
| T9 | Reporting | each REP rule fires for cleared and never for uncleared; ELIG rules the reverse; REP-08 present whenever any REP warning is; no reporting text matches a number followed by "day" |
| T10 | Never suggest | phrase lint over rule titles, reasons, message templates and UI strings (for example "to make", "would become No", "consider removing", "you could", "instead,", "try "); no control creates an op except the user's add, change and remove; scenario order never depends on class or tier. Build review 2026-12-13: the lint covers the SC-10, Q1-03, Q1-05, Q4-01, Q4-03, Q4-D7, Q1-D4 and DATA-06 messages; the SC-10 message never names the answer to give. Re-check 2026-12-13: the lint also covers the DATA-07, ADP-06 and amended DATA-02, Q4-D7 and SC-10 (SC-3) messages, the field labels and hints of 2.3 (R-6, R-10), the unreadable-snapshot banner, and the backup and reopen dialogs of 2.7 |
| T11 | Adoption and export | export refused for draft, set aside, missing or future date, unconfirmed attestation, missing name or title, open errors, Undetermined items, stale substance check; adopted scenario read-only; reopen clears adoption with audit; export reads the snapshot, not the live record; envelope fields and hash verify; `sf328Record` keys are a subset of the SF 328 tool's `blankRecord()` and its option values are in the SF 328 vocabularies; cert absent. Optional local section when `SF328_REF` points to the clone: run the SF 328 tool's `normalizeRecord()` and `validate()` on the export and require none of Q1-01, Q1-02, Q2-01, Q3-01, Q3-05, Q4-01 to Q4-04, Q5-01, Q6-01, Q7-01, Q7-03, Q7-04, Q8-01. Build review 2026-12-13: adoption and export refuse an adoption date before the baseline `asOf` (m-3). Export refuses a snapshot whose `state` re-derives different items, such as the P5 fixture, a 60% owner added to the frozen state with Q1 left No (m-1). The `reportsToForeign` control row carries `reportsToCountry` (m-5). A Q4-D7-only director exports one control row with `appointedByCountry`, and the SF 328 tool's Q4-05 does not fire on it (OD-13). `holdings[].country` is the affiliate's own country (N-9). `explain['1']` is filled only when Q1 is Yes solely through Q1-D4 (OD-15). A two-tier chain fixture records the SF 328 tool's Q1-04 result for DQ-8 without failing. Re-check 2026-12-13: (R-4) a snapshot whose reason messages differ from a fresh derivation, while answers, rule IDs and keys agree, still exports; a changed rule ID or key, or a changed answer, refuses. (R-5) The export's `substanceCheck.questions[]` carry `contradicted`, false or null in a genuine export. (R-9) Export refuses a snapshot whose state `asOf` is blank (ADP-06). (OD-16) An officer for whom Q4-D7 and Q4-01 both fire exports one control row with `appointedByCountry` and the authority text of 10.3, and the SF 328 tool's Q4-05 does not fire on it. (R-3) The same record with and without a field that has a blank default gives the same baseline hash; filling or clearing any value changes it. Cross-version case: a backup whose people rows lack `reportsToCountry` and `appointedByCountry`, adopted under the canonical hash, imports and shows no ADP-04. (OD-18) Export of an adopted scenario whose snapshot is unreadable is refused with the reason |
| T12 | Storage and backup | IndexedDB round trip and reload; `localStorage` fallback; backup hash and count refusal; tampered file refused; prototype keys stripped; newer replaces older; over-size file refused. Build review 2026-12-13 (B-1, m-1, m-2): an imported backup whose adopted snapshot is shape-valid but hostile or inconsistent (a factor number carrying markup, an unknown answer in a `diff` entry, a short `factors.baseline`, a state that contradicts its items) loads without an exception. It renders as text on Result and Print and is refused at Export. Re-check 2026-12-13 (OD-18, R-1): **unreadable, then saved**: a stored adopted record whose snapshot fails the check (an outcome class from a later release; separately, a snapshot with `version` 2) is opened, an unrelated field is edited and saved, and the stored snapshot still deep-equals the original; the scenario shows the unreadable banner with the reason, export and next baseline are refused, and a hostile string placed in that snapshot appears in no view. **Readable, with an unknown key**: a snapshot that passes the check but carries a key this release does not know keeps that key in storage after an edit and a save. **Backup**: a full backup with an unreadable snapshot first offers the three choices of 2.7; "Write full backup" writes the raw snapshot deep-equal, and importing that file into this release is refused whole, naming it; "Write backup without these records" leaves those records out, imports cleanly into this release, and changes nothing in storage. **Reopen**: reopening such a scenario says that the snapshot will be discarded; afterwards `adoption` is null and the audit entry records the discard and the reason |
| T13 | Escaping | hostile names render as text on the dashboard, tables, findings, results, compare, dialogs and print view. Build review 2026-12-13 (B-1): hostile values in the internal fields of an imported record (snapshot factors, diff, outcome, row ids, finding keys) render as text or are normalized away, on every view. Re-check 2026-12-13 (OD-18): hostile values in a stored snapshot this release cannot read reach no view; the reason text that names the failed field is escaped |
| T14 | No network | jsdom: `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` replaced by recorders; a full UI walk-through ends with zero calls. Browser smoke (reused): a page `fetch` is blocked by the CSP; no load errors, exceptions or console errors. Build review 2026-12-13 (B-1): under the shipped CSP, an element with an inline event-handler attribute inserted into the page does not run its handler. Re-check 2026-12-13 (from "What the tests do not cover"): the browser smoke also walks the print view, compare and the export dialog under the shipped CSP, with a schema-valid backup carrying markup in every free-text string of the record and of its snapshot. It records no CSP violation and no injected element, and a `javascript:` link and a created script element do not run |
| T15 | Workflow pins | Re-check 2026-12-13 (m-6): every `uses:` line in `.github/workflows/*.yml` names a 40-character hexadecimal commit SHA followed by a comment naming the tag; a tag or branch alone fails (section 13) |

---

## 15. Build plan

Each slice is one implementer packet, followed by a test-writer packet. Nothing starts before Gate 1.

| Slice | Content | Done when |
|---|---|---|
| S1 | Skeleton: `foci_app.html` with CSP, disclaimer, dashboard, entity create, open, delete; storage (reused); `build_release.py`; `package.json`; harness with T1 and a T12 round trip | `build_release.py --check` passes; T1 passes; a record survives reload |
| S2 | Rule framework (reused `rule`, `validate`, `tally`, reviewed warnings), entity profile step, ENT and DATA rules, statements and disclaimer components, catalog generator, rules.md sync test | T2 passes for the rules present; T3 for ENT and DATA; catalog generated |
| S3 | L1 and L5 tables, completeness confirmations, Q1, Q2 and Q4-D4 derivations, Undetermined logic, baseline evaluation page; Q1, Q2, STR rules | T3, T4 for these rules; baseline evaluation shows statements (T8 for that view) |
| S4 | L2, L3, L4 (people and rights), Q3, Q4, Q8 derivations, KMP rules | T3, T4 for these rules |
| S5 | L6, L7, L8, L9, Other factors; Q5, Q6, Q7, Q9 derivations; ORG rules; revenue projection rule | T3, T4 for these rules; all ten items evaluate on the baseline |
| S6 | Scenario model and engine (3.1, 3.3), scenario editor, diff table, ADP-03, Q4-02, ORG-01 | T5 passes |
| S7 | Substance check UI, staleness, SC-00 to SC-09 | T3 for SC rules; T6 cases on the check |
| S8 | Outcome (section 5), tier (section 7), 117.11(b) factors, cost slot, scenario result page, compare view, print | T6, T7 pass; T8 for result, compare and print |
| S9 | Reporting panel, REP and ELIG rules | T9 passes |
| S10 | Adoption dialog, snapshot, lock and reopen, export envelope and mapping, ADP rules | T11 passes (cross-tool section run locally) |
| S11 | Backup and restore (reused), size limit, escaping sweep, start next baseline | T12, T13 pass |
| S12 | Browser smoke, no-network walk-through, demo build, user manual, security fact sheet, RUN_TESTS, CI workflow (not pushed) | T14 passes; full suite green; then independent reviewer audit before Gate 2 |
| S13 | Build review 2026-12-13: the design amendments in 15.1 marked "design", after the implementation-only fixes | T1 to T14 pass with the additions marked in section 14; independent re-review before Gate 2 |
| S14 | Re-check 2026-12-13: the amendments in 15.2 (OD-16 to OD-18 and the architect's re-check amendments), then the action pins once the SHAs are looked up | T1 to T15 pass with the re-check additions in section 14; the reviewer re-tests the M-2 residual and R-1 before Gate 2 |

### 15.1 Review fixes (build review 2026-12-13)

"Design" means this file or rules.md changed; "Implementation" means the design already required it, or it is a code, test or document fix outside these two files.

| Finding | Fix | Where |
|---|---|---|
| B-1 | Escape internal fields; normalize the frozen snapshot on load; hash-based `script-src`, no inline handlers | Design: 11, 13, T1, T12, T13, T14. Implementation |
| M-1 | The record wins (OD-14): a contradicted No blocks Negated and adoption | Design: 5 step 2, 6, 6.1; SC-10; T6 |
| M-2 | A foreign-appointed director makes Q4 Yes (OD-13). The residual for other management positions is closed by OD-16 (15.2) | Design: Q4-D7, Q4-01, Q4-03, 7.2, 10.3; T3, T5, T7, T11 |
| M-3 | A blank owner country that could change Q1 makes it Undetermined; a warning for every blank owner country | Design: 3.2; Q1-05; T4, T5 |
| M-4 | SC-06 is reflected only through Q4-D6 or Q8-D1 | Design: 6; SC-06; T6 |
| M-5 | Class definition (and the Negated sentence) beside every class label | Design: 5, 12 item 4; T8. Implementation |
| M-6 | DATA-03 adds direct holdings only | Design: 2.3; DATA-03; 10.4 item 9, DQ-8; T4 |
| M-7 | "DoDM 5220.32 Volume 2" [S05] | Implementation only (app, manual, test) |
| m-1 | Export re-derives the items from the snapshot state | Design: 10.1; T11, T12. Implementation |
| m-2 | Fallbacks and snapshot normalization | Design: 11; T12. Implementation |
| m-3 | Adoption date not before the baseline `asOf` (Error) | Design: 2.7, 10.1; DATA-02; T4, T11 |
| m-4 | Documentation overstatements | Design: 6 intro, 10.2, 11, 12 item 12. Implementation: fact sheet, SECURITY.md, manual |
| m-5 | `reportsToCountry` (and `appointedByCountry`); Q4-03 | Design: 2.3, 10.3; T3, T11 |
| m-6 | Pin CI actions to commit SHAs | Before any release or attestation workflow (Gate 2). Recorded in section 13 and T15 at the re-check (15.2) |
| N-1 | Q4-D6 retitled to match its trigger | Design: rules.md |
| N-2, N-3, N-5, N-6 | Reviewed state in the baseline evaluation; scenario-level reviewed control or a recorded choice; Q5 named in the Q7-02 message; edition note on the next baseline | Implementation; no design change. If N-3 is settled by not adding the control, section 4 must record that choice (recorded at the re-check, 15.2) |
| N-4 | "Subscribe to" reaches a right on exercise (OD-15, I-10) | Design: 3.2, 6, 6.1, 7.2, 10.3; Q1-D4, Q1-03, SC-08; T4 to T7, T11 |
| N-7 | Warn when a parent and an owner row with one name carry different figures | Design: DATA-06; T3 |
| N-8 | Remove Q4-02 from `DEFERRED_COVERAGE` | Implementation (test bookkeeping) |
| N-9 | Considered. Holdings take the affiliate's own country, because the Q2 instructions ask the "country of registration" [S01 Instructions Q2]. Affiliates under 10% stay listed (no source limits the list) | Design: 10.3; T11 |

### 15.2 Re-check fixes (re-check 2026-12-13)

From `docs/reviews/BUILD_REVIEW_2026-12-13_RECHECK.md`. "Design" and "Implementation" mean the same as in 15.1.

| Finding | Fix | Where |
|---|---|---|
| M-2 residual | OD-16: Q4-D7 covers every management position, not only directors. Q4-01's reason and reference follow it, and Q4-03 covers the same persons. A non-director gives CTRL. The export control row names the position. The negative test cases become positive ones | Design: 2.3, 7.2, 10.3; Q4-D7, Q4-01, Q4-03; T3, T5, T7, T11 |
| N-3 (partly closed) | Section 4 records that no warning can be marked reviewed from a scenario's result, and why | Design: 4 |
| m-6 | Actions pinned by full commit SHA, with the tag in a trailing comment; T15 | Design: 13; T15. Implementation: `verify.yml`, after a networked lookup of each SHA |
| R-1 | OD-18: the stored snapshot is never rewritten; an unreadable one is kept, shown as unreadable with the reason, never rendered or exported, and removed only by Reopen; `snapshot.version`; the backup rule | Design: 2.7, 10.1, 11, 12; T12, T13 |
| R-2 | Placeholder country text is read as blank everywhere; DATA-07 (Note) names it | Design: 2.4, 3.2; DATA-07; triggers of DATA-04, DATA-05, Q1-05, Q4-03; T3, T5 |
| R-3 | The baseline hash is taken over a canonical form that leaves out blank members | Design: 2.7; ADP-04 trigger; T11 |
| R-4 | Export re-derivation compares answers, rule IDs and finding keys, not message text; snapshot reasons carry their key | Design: 2.7, 10.1; T11 |
| R-5 | The export's substance check carries `contradicted`; the Gate 3 importer refuses a payload holding a true one | Design: 10.2, 10.4 item 10; T11 |
| R-6 | `pctOnExercise` is labelled and explained as the total held after exercise | Design: 2.3; T4 |
| R-7 | Considered; no change. The duplicate Q1-D4 reason changes no answer, and `explain['1']` is already filled only when every Q1 reason is Q1-D4 | None |
| R-8 | OD-17: the SC-3 record test; DQ-9 on its consequences and scope | Design: 6.1; SC-10 trigger; T6; DQ-9 |
| R-9 | (a) ADP-06 (Error): adoption needs the baseline date, and export refuses without it. (b) DATA-02 flags a baseline date after today on its own field, and holds back the adoption-date comparison while it does. (c) No change | Design: 2.2, 2.7, 10.1; ADP-06, DATA-02; T3, T4, T11 |
| R-10 | The "appointed by a foreign person" field and its hint describe present power; Q4-D7's wording follows | Design: 2.3, 10.3; Q4-D7; T5 |
| Regression note (style-src) | One sentence in section 11 on what escaping still guards | Design: 11 |
| Browser coverage | The browser smoke walks print, compare and the export dialog with hostile text under the shipped CSP | Design: T14. Implementation |

---

## 16. Owner decisions

### 16.1 At Gate 1

**Approved by the owner on 2026-12-12: all twelve recommendations** (OD-1 (b), OD-2 (a), OD-3 (a), OD-4 (a), OD-5 (a), OD-6 (a), OD-7 (a), OD-8 (a), OD-9 approve all, OD-10 (a), OD-11 (a), OD-12 (a)). Gate 1 is passed; the build follows section 15.

1. **OD-1 Outcome labels and a fourth class.** The product's three classes do not cover a scenario that adds FOCI (for example a new foreign investor), and two labels can mislead: DoD uses "negation" for voting trust and proxy agreements [S05 Glossary], and "Not reducible by restructuring" claims something about every possible restructuring, while the tool can only judge this one. Options: (a) keep the three labels and add "Adds FOCI indicators"; (b) as (a), but display "Not reduced by these changes" for the last class; (c) three classes only, with increases shown as "Not reducible". **Recommend (b)**, with the Negated definition line in section 5 in every case.
2. **OD-2 Material-change triggers (ISL 2009-03).** No current definition of "material change" was found; the only matrix is expired ISL 2009-03, keyed to the ten-question form, and its revenue figure no longer matches the form [S10; G4; OQ-2]. Options: (a) treat any answer change as a likely material change (REP-04) and any other change in FOCI facts as "check CSA guidance" (REP-05), using no ISL numbers; (b) as (a), and also show the ISL 2009-03 rows labeled "expired, for reference only"; (c) use the ISL numbers as live triggers. **Recommend (a).** (c) would present a withdrawn rule as current.
3. **OD-3 Percentage-to-instrument heuristic.** Part 117 has no numeric thresholds for instrument choice [OQ-3]. Options: (a) qualitative triggers only, with "more than 50% of the vote" from the 117.3(b) parent definition as the single number, and ranges where the facts do not settle control (section 7); (b) add tool-defined percentage bands, labeled as the tool's own heuristic; (c) no tier at all. **Recommend (a).**
4. **OD-4 Observers.** No source mentions observers [G11; OQ-6]. Options: (a) an observer is not a governing-body member for Q3 and does not by itself make Q4 Yes; the observer right is an arrangement (Q5) when held by contract, and SC-3 must be answered, a Yes requiring Q4 or Q9; (b) treat any foreign observer seat as Q4 Yes; (c) treat it as Q9 Yes. **Recommend (a)**: it follows the form's words and still blocks Negated when the observer has influence.
5. **OD-5 Vetoes and negative control.** Neither term appears in Part 117, the form or DoDM V2; Q4 covers "power ... to control or direct any decisions", by contract or other means [OQ-6]. Options: (a) any foreign veto or consent right makes Q4 Yes (Q4-D2); (b) mark Q4 Undetermined for the user to settle; (c) exempt minority protections by borrowing 31 CFR 800.208(c), which the form does not incorporate. **Recommend (a)**; it also matches the SF 328 tool, whose Q4-02 rule errors on veto rights with Q4 answered No, so the export will not contradict the importer.
6. **OD-6 Statement of Full Disclosure and Schedule 13D conflicts.** REV. 7/2026 still carries the Statement; the October 2026 newsletter says it is retired, and also that Schedules 13D and 13G are no longer required for Q1, while 117.8(c)(7)(v) still says to forward a 13D [OQ-7]. Options: (a) export Q8 persons into the SF 328 tool's `individuals[]` with only the fields Q8's instructions require, leave Statement-only fields blank, and show REP-13 on the 13D point; (b) export Q8 persons only in `evaluation`; (c) wait for DCSA. **Recommend (a)**; the SF 328 tool owns whether the Statement is printed.
7. **OD-7 dcsa.mil unreachable.** DCSA's FOCI and mitigation pages returned HTTP 403 [G1]; their guidance on instruments, durations, fees, and possibly material change and changed-condition reporting, is not represented. Options: (a) build to the current research; show the research date and this gap in About; before Gate 2, the owner saves the pages through a normal browser into the library and the researcher re-checks the rule list; (b) hold the build until the pages are read; (c) proceed without a re-check. **Recommend (a).** Update 2026-12-13: the check was done on 2026-12-13 (`docs/research/od7_recheck_2026-12-13.md`); the owner's choice (a) is fulfilled except that the pages were read in the desktop app's browser, not saved into the library.
8. **OD-8 Form revision.** The tool follows SF 328 REV. 7/2026, as the SF 328 tool does; REV. 5/2025 also exists, whether DCSA still accepts it is unknown, and the "DRAFT / SAMPLE" header text in the form's template is unexplained [OQ-12, OQ-17; G2, G3]. Options: (a) follow REV. 7/2026, show the edition on every result and in the export, importer refuses a mismatch; (b) support both revisions. **Recommend (a).**
9. **OD-9 Approve the interpretations as a set.** Section 17.1 lists I-1 to I-9, each a reading of form or regulation text where no source states the rule directly (for example, foreign revenue and foreign debt make Q5 Yes; projected revenue does not change Q7). Options: approve all; or approve with named exceptions, each of which becomes an Undetermined answer the user must settle. **Recommend approve all.**
10. **OD-10 Sensitive data at rest.** A filled SF 328 is CUI (PROPIN, FEDCON) [S01 header; OQ-13], and this tool holds the same facts plus planned transactions. Options: (a) the SF 328 tool's posture: no encryption, a clear notice, handling left to the organization; (b) add passphrase encryption for storage and backups (new cryptographic code, more to review, a lost passphrase loses data). **Recommend (a)** for v1.
11. **OD-11 Export content.** Options: (a) export derived answers and the supporting tables, imported as a draft that the SF 328 tool's own rules re-check (section 10); (b) export tables only and let the user answer in the SF 328 tool. **Recommend (a)**; the import is still a draft that someone must review and sign.
12. **OD-12 Agency naming.** Part 117 says CSA, DoDM V2 says DSS, the form says Department of War [OQ-9]. Options: (a) say "DCSA" in user text, as the SF 328 tool and the product safeguards do, quoting sources as written, with one glossary line mapping the terms; (b) say "the CSA" throughout. **Recommend (a).**

### 16.2 Owner decisions after the build review (2026-12-13)

Made by the owner on 2026-12-13 on the open questions of `docs/reviews/BUILD_REVIEW_2026-12-13.md`. The options are those the review framed.

13. **OD-13 A director appointed by a foreign person (review M-2, open question 1).**
    - **Question.** A U.S. director recorded with `appointedByForeign` true, with nothing else foreign, gave Negated at T0 and exported Q4 No, with only the Q4-01 warning shown. Should that make Q4 Yes?
    - **Options.** (a) A new Q4 derivation. (b) Make Q4-01 an Error that also blocks Negated, leaving Q4's answer to the recorded rights.
    - **Choice: (a)**, for any governing-body member (role director). It cites S01 Q4: "binding authority or the power, direct or indirect, whether or not exercised, to control the election, appointment, or tenure of members of your organization's governing body" [sf328.md §3].
    - **Effect.** New Q4-D7 (derivation). Q4-01 stays a Warning for the missing matching right. The REP fact (7.2) now takes effect, because step 1 of 7.3 no longer applies. The export adds a control row (10.3); Q4-03 asks for the appointer and its country.
    - **Not decided.** Appointments to other management positions (DQ-4; decided by OD-16).
14. **OD-14 A No answer the record contradicts (review M-1, open question 2).**
    - **Question.** When the recorded structure already shows what a substance-check question asks about, does a No answer stand?
    - **Options.** (a) "The record wins": the No counts as Yes for blocking Negated, and an Error blocks adoption until the user reconciles the answer with the data. (b) Block Negated only, with no Error. (c) No change: the answer stands, with warnings such as Q1-03 only.
    - **Choice: (a).**
    - **Effect.** Section 6.1 record tests; SC-10 (Error); section 5, step 2 reads `blocksNegated`.
    - **Application.** The architect applies the rule only where the recorded data itself establishes the fact asked about: SC-1, SC-2, SC-4, SC-6 and SC-8. SC-3, SC-5 and SC-7 have no test. The owner is asked to confirm this application (DQ-6). (SC-3 has a test since OD-17.)
15. **OD-15 "Subscribe to" and rights on exercise (review N-4, open question 3).**
    - **Question.** Does S01 Q1's "subscribe to 5 percent or more" reach an exercisable option, warrant, convertible or contingent right that would reach 5% or more on exercise?
    - **Options.** (a) Yes: Q1 is Yes on the percentage on exercise, under a new interpretation labeled as the tool's own reading. (b) No: Q1 measures present holdings and Q1-03 warns (the design approved at Gate 1).
    - **Choice: (a).** This applies to a foreign person holding such a right recorded on an owner. It applies alone or, where applicable, in a same-country or affiliated aggregate. No source in `docs/research/` defines "subscribe to", so this is I-10, the tool's own reading, chosen so the form does not understate.
    - **Effect.** Q1-D4 (derivation). Q1-03 narrowed to debts. A right with no percentage on exercise makes Q1 Undetermined (3.2). SC-8 record test and reflection (6, 6.1). `explain['1']` in the export (10.3).
    - **Not decided.** Conversion rights recorded only on a debt (DQ-5).

### 16.3 Owner decisions after the re-check (2026-12-13)

Made by the owner on 2026-12-13 on the open questions of `docs/reviews/BUILD_REVIEW_2026-12-13_RECHECK.md`. The options are those put to the owner in DQ-4, DQ-6 and the re-check.

16. **OD-16 Appointment to other management positions (DQ-4; re-check M-2 residual, open question 1).**
    - **Question.** Should a foreign person's power to appoint an officer, manager, committee member or other management position make Q4 Yes, as it does for a governing-body member under OD-13?
    - **Options.** (a) Yes: extend Q4-D7 to those positions. (b) No: keep Q4-01 as a Warning for them, optionally with a record test that blocks Negated (the re-check offered "SC-4 contradicted by `appointedByForeign` on any role but observer").
    - **Choice: (a).** Any officer, manager, committee member or director appointed by a foreign person makes Q4 Yes. It cites S01 Q4: "...to control the election, appointment, or tenure of members of your organization's governing body or other management positions of your organization..." [sf328.md §3].
    - **Application.** DQ-4 asked about "an officer, manager or other management position". The tool's management positions are every role except observer (2.3, Q3-D1). That covers the four the owner named and also SMO, FSO, ITPSO and other KMP, which S01 Definitions "Management Positions" lists too [sf328.md §5]. An observer only is not a management position (OD-4) and falls under OD-17 instead.
    - **Effect.** Q4-D7 widened, with present-power wording (R-10). Q4-01's reason and reference follow. Q4-03 covers the same persons. A non-director gives CTRL, not REP (7.2). The export control row names the position (10.3). Option (b)'s record test is not added, because with Q4 Yes no path to Negated remains.
17. **OD-17 "Record wins" for SC-3 (DQ-6; re-check R-8, open question 2).**
    - **Question.** Should a foreign or foreign-representing observer contradict an SC-3 No?
    - **Options.** (a) Yes: a recorded observer whose `foreignRole` is filled, or who represents a foreign person, contradicts a No on SC-3, as OD-14 does for the other tests. (b) No: keep SC-3 without a test, as applied under OD-14.
    - **Choice: (a).** It blocks Negated and adoption until reconciled.
    - **Application.** The owner asked the architect to define exactly which recorded fields show representation, from the L3 people table. They are a person whose roles include observer with `foreignRole` filled, `foreignRoleParty` filled, `appointedByForeign` true or `reportsToForeign` true (6.1). The last two are SC-3's own words, "appointed by or acting for" a foreign person.
    - **Effect.** The SC-3 row of 6.1. SC-10's trigger includes SC-3. `contradicted` is null only for SC-5 and SC-7.
    - **Consequence and scope.** With SC-03 (OD-4), such a scenario can be adopted only with Q4 or Q9 Yes, or after the record changes (6.1). Observers with no recorded tie are not covered. DQ-9 asks the owner about both.
    - **Closes.** The SC-3 part of DQ-6.
18. **OD-18 A frozen snapshot that fails validation (re-check R-1, open question 3).**
    - **Question.** When a stored snapshot cannot be read, should the record keep the raw snapshot or refuse to save?
    - **Options.** (a) Keep the stored snapshot as it was, using a checked copy only in memory. (b) Refuse to save a record while any snapshot is refused, and say why.
    - **Choice: (a).** A frozen snapshot that fails validation is kept in storage exactly as stored: never overwritten, never erased by a later save, never rendered or exported. The scenario shows that its snapshot cannot be read and why, export is refused, and the user may reopen it.
    - **Application** (the architect's, 2.7):
      - storage writes every snapshot exactly as read, including readable ones carrying keys this release does not know;
      - the reason is computed on each read and not stored;
      - `snapshot.version` names a later release's snapshot;
      - Reopen is the only action that discards it.
    - **Backups** (the architect's rule, 2.7). Import keeps the build-review rule and refuses a file holding an unreadable snapshot. Backup export writes snapshots exactly as stored, and offers a full backup (which this release cannot import) or one without the affected records (which it can).

---

## 17. Interpretations, design questions and research open questions

### 17.1 Interpretations adopted (I-1 to I-9 approved together under OD-9; I-10 under OD-15)

| ID | Interpretation | Basis | Used by |
|---|---|---|---|
| I-1 | Same-country or affiliated foreign holdings that reach 5% together make Q1 Yes. | S01 Instructions Q1 item (5); same reading as the SF 328 tool's Q1-02 | Q1-D2 |
| I-2 | "Effectively owns or controls" is indicated by more than 50% of the vote held by one foreign interest or affiliated group, a foreign or foreign-controlled parent, or foreign rights to appoint a board majority; the same facts make Q4 Yes. No source defines the phrase. | S03 §117.3(b) "Parent"; S01 Q4; S05 Encl. 3 para 3.a; OQ-3 | Q4-D4, section 7 |
| I-3 | Foreign debt, foreign revenue sources and contract-based foreign rights are contracts or agreements with a foreign person, so Q5 is Yes. | S01 Q5 and Instructions Q5 coverage | Q5-D2 to Q5-D4 |
| I-4 | A U.S. manager who takes direction from or needs approval of a foreign person gives that person power to direct decisions (Q4). | S01 Q4 | Q4-D6 |
| I-5 | Q7 changes only when actual figures for a later completed fiscal year are entered. | S01 Q7 ("last fiscal year") | Q7-02, 3.1 |
| I-6 | Moving an item among the entity's parents, subsidiaries, branches and divisions changes no answer. | S01 Definitions "Organization" | ORG-01 |
| I-7 | A waived or unused right counts until it ends. | S01 Q4 ("whether or not exercised"); S05 Encl. 3 para 3.a | Q4-02 |
| I-8 | A dual national holding U.S. citizenship is not a foreign national. | S03 §117.3(b) "Foreign national"; same as the SF 328 tool | 2.4, Q3-01 |
| I-9 | A substance-check Unsure blocks Negated and adoption, like a Yes. | S01 PENALTY NOTICE; product safeguard | section 5, SC-09 |
| I-10 | **The tool's own reading; approved by OD-15 (2026-12-13), not under OD-9.** A foreign person that holds a right to acquire ownership on exercise or conversion "subscribes to" the percentage it would hold on exercise. The right may be an option, warrant, convertible or other contingent right, recorded on an owner as `contingent` with `pctOnExercise`. Q1 is Yes when that percentage is 5% or more. It counts alone, or added to same-country or affiliated holdings as I-1 adds them, with each such owner counted at the larger of its present figure and its percentage on exercise. No source in `docs/research/` defines "subscribe to". The reading is chosen so the form does not understate, and it rests only on the form's wording. | S01 Q1 ("directly or indirectly, own, beneficially own, or subscribe to 5 percent or more of the outstanding shares of any class of stock, participation interest, units, or total capital commitment") [sf328.md §3]. Context, not a definition: S01 Instructions Q1 item (2) asks for "special convertible rights"; S01 Instructions Q6 asks the ownership a convertible debenture would give [sf328.md §4] | Q1-D4, Q1-03, 3.2, SC-08, 6.1 |

### 17.2 Design questions with no source (not encoded as rules)

- **DQ-1** How an in-process entity updates an SF 328 it has already submitted. 117.8(c)(7) is written for contractors; nothing found covers in-process updates. The tool shows ELIG-02 and no duty.
- **DQ-2** Whether a cleared subsidiary's SF 328 should carry its uncleared parent's foreign items, given that the form's "Organization" includes parents [S01 Definitions] while the Handbook has the highest uncleared U.S. parent file its own SF 328 [S09 p. 46]. The tool follows the form's definition (I-6) and says so in help text.
- **DQ-3** Whether DCSA treats a board-majority appointment right as effective control when `board.votingSeats` is unknown. The tool shows a range (section 7.3, step 3).

### 17.4 Questions raised by the build-review amendments (owner to decide)

Each is encoded only as stated here until the owner decides.

- **DQ-4 (scope of OD-13). Closed 2026-12-13 by OD-16: yes.** Q4-D7 covered governing-body members. S01 Q4's same clause also names "other management positions" [sf328.md §3]. Should `appointedByForeign` on an officer, manager or other management position also make Q4 Yes? Recommended yes: the form's wording supports it, and it cannot understate.
- **DQ-5 (scope of OD-15).** Should a foreign creditor's conversion right (a debt with `convertible` true and `conversionPct` 5 or more) also make Q1 Yes under I-10? The same right gives different Q1 answers depending on whether it is recorded on an owner or on a debt. **Recommend yes**, for the reason I-10 gives. Until decided, Q1-03 warns. Q6 is Yes for any foreign debt (Q6-D1), and SC-8's record test covers the debt, so no path to Negated is open.
- **DQ-6 (application of OD-14). Partly closed 2026-12-13: the SC-3 part by OD-17.** Still open: confirm the record tests in 6.1:
  - tests for SC-1, SC-2, SC-4, SC-6 and SC-8 (and SC-3, decided by OD-17), none for SC-5 and SC-7;
  - SC-1 narrowed to the forms it names (side letter, understanding, arrangement; oral or implied form; a right resting on an informal or oral understanding);
  - SC-4 read from `nominee` on a foreign-owner row.
  The alternative, reading the whole "Must be reflected as" column, would make any foreign revenue source contradict an SC-5 No and any recorded contract contradict an SC-1 No. That would force Yes answers that may be untrue.
- **DQ-7.** Should a right that would give more than 50% of the vote on exercise count toward Q4-D4 and MAJ? Q4 counts power "whether or not exercised" [sf328.md §3]. I-10 covers Q1 only, and nothing here changes Q4 or the tier.
- **DQ-8 (Gate 3).** The SF 328 tool's 100% check adds indirect owner rows, so an exported two-tier chain trips it after import (10.4 item 9). The fix is the SF 328 tool's, at Gate 3.
- **DQ-9 (consequences and scope of OD-17; re-check 2026-12-13).** **Decided by the owner on 2026-12-13: (a) confirmed; (b) ties only** (only the four ties of 6.1 count; a non-U.S. citizen observer with no recorded tie keeps the Q3-02 note, consistent with OD-4).
  - **(a) Confirm the combined effect.** Under SC-03 (OD-4), a Yes on SC-3 needs an L2 observer right and Q4 or Q9 Yes. Under OD-17, a No is contradicted while the record keeps an observer with one of the ties in 6.1. Together, such a scenario can be adopted only with Q4 or Q9 Yes, or after the record changes, even where the observer could not in fact affect decisions. The only other way to avoid that is to relax SC-03, which reopens OD-4. **Recommend confirming**: a Yes cannot understate. The tool reads a foreign-tied observer at board meetings as the kind of information Q9 asks about ("information ... indicating that a foreign person(s) could control or influence") [sf328.md §3]; that reading is the tool's own.
  - **(b) Scope.** Should a non-U.S. citizen observer with no recorded tie, or a foreign "Observer or attendance right" in L2, also contradict an SC-3 No? SC-3's words begin "any foreign person". With (a), this would make Q4 or Q9 Yes for every foreign observer, close to OD-4 option (c), which the owner declined at Gate 1. **Recommend leaving it as decided** unless the owner revisits OD-4. Until decided, only the four ties of 6.1 count, and Q3-02 notes a foreign observer.

### 17.3 Disposition of research open questions

| OQ | Disposition |
|---|---|
| OQ-1 deadline | No deadline shown; REP-08 |
| OQ-2 material change | OD-2; REP-04, REP-05 |
| OQ-3 instrument mapping | OD-3; I-2; section 7; "not mitigable" is not used as a label |
| OQ-4 117.11(a)(1)(ii) wording | Quoted only alongside S05 3.a and the S01 Q4 NOTE; no rule rests on it alone |
| OQ-5 cross-reference | KMP-03 cites 117.7(c)(2) |
| OQ-6 observers, vetoes | OD-4, OD-5; SC-2, SC-3 |
| OQ-7 Statement, 13D | OD-6; REP-13 |
| OQ-8 SSA outside directors | No count of outside directors is stated anywhere in the tool |
| OQ-9 agency naming | OD-12 |
| OQ-10 lever taxonomy | Stated in help text as the project's own |
| OQ-11 document locators | SF 328 tool's concern; not collected here |
| OQ-12, OQ-17 revision | OD-8 |
| OQ-13 CUI handling | OD-10; ADP-05; disclaimer |
| OQ-14 segment separation | ORG-02 |
| OQ-15 duration | No duration shown (OQ-15 is partly settled by S20-5, five years for PA/VT and SSA; "No duration shown" remains a valid design choice, B-3) |
| OQ-16 foreign ultimate parent | STR-04 |

---

## Appendix A. Reuse from the SF 328 tool (`../sf328-ref`, read-only)

Copied code keeps a header comment naming its origin (sf328-ref v1.0.0, 019e17d, MIT, same author).

| What | Where in sf328-ref | Use here |
|---|---|---|
| Helpers `esc`, `txt`, `num`, `filled`, `uid`, `validIso`, `todayIso`, `clone`, `normName`, `normCountry`, `isUS`/`US_TOKENS`, `safeName`, `plural` | `01_TOOL/src/sf328_app.html` | unchanged |
| `blankRecord`, `deepMerge`, `stripBad`, `BAD_KEYS`, `normalizeRecord` | same | adapted to this record shape |
| `rule`, `validate`, `tally`, reviewed-warning `dismissed` map | same | unchanged, plus `item` on derivation rules |
| Storage `dbOpen`, `storeAll/Get/Put/Del`, `localStorage` fallback, debounced save | same | new DB name |
| `sha256Hex` with `sha256Js` fallback; `makeBackup`, `readBackup`, `importBackupText` | same | new format name; size limit added |
| `modal`, `uiConfirm`, `uiPrompt`, `toast`, `downloadBytes`, settings and theme | same | unchanged |
| `startNext` pattern | same | "Start next baseline" |
| Vocabularies `ORG_TYPES`, `CLEARANCE`, list option strings, `REASONS` keys | same | copied verbatim for the export |
| CSP meta and disclaimer notice | same, lines 16 and 163 | CSP adapted: identical except `script-src`, which allows the one script block by SHA-256 instead of `'unsafe-inline'` (build review 2026-12-13, B-1); notice adapted |
| `build_release.py` | `01_TOOL/` | adapted (no embedded parts) |
| Regression harness | `01_TOOL/sf328_regression.js` | structure and section-1 checks |
| Browser smoke test | `01_TOOL/browser_smoke.js` | CSP and download checks |
| Rule catalog generator | `02_DOCS/make_rule_catalog.py`, `dump_rules.js` | adapted |
| CI | `.github/workflows/verify.yml`, `.github/scripts/check_scripts.py` | later, after Gate 2 |
