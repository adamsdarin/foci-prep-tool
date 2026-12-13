# FOCI Prep Tool: design

Status: **draft for Gate 1** (owner approval required before any build). Prepared 2026-12-12 by the architect.

Basis: `docs/research/` as of 2026-12-12 (library release `policy-nisp-20261210-fr-2026-25027`). Source IDs (S01, S03, ...) are defined in `docs/research/foci_sources.md` section 1; research open questions are OQ-1 to OQ-17 there. This design adds interpretations (I-n), design questions (DQ-n) and owner decisions (OD-n), all in sections 16 and 17. Nothing regulatory here comes from anywhere but the research files. The full rule table is `docs/design/rules.md`.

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

### 2.3 The levers

The nine levers are the project's taxonomy, not a source's [OQ-10]; the UI says so once, in the help text. Each lever is one step of the baseline screen. "Foreign only" lists hold foreign persons only, as in the SF 328 tool's tables; DATA-04 refuses U.S. rows there.

| Lever | Collection | Fields (beyond `id`) | Items it can decide |
|---|---|---|---|
| L1 Foreign ownership percentage and chain | `owners[]` (foreign only) | name; kind (SF 328 owner kinds); country; foreignControlled; controlledBy; controllerCountry; govt; pctEquity; pctVoting; pctClassMax (highest share of any one class); pctCommitment (share of total capital commitment, including subscribed); indirect; via (intermediate holder); affiliateGroup (label that joins affiliated holders); nominee; beneficialOwner; investorsIdentified ('', Yes, No, Not applicable); contingent (option, warrant, conversion, buy-back: text); pctOnExercise | Q1, Q4 |
| L2 Board seats, observers, veto and negative-control rights | `board.votingSeats`; `rights[]` (foreign only); board and observer persons are in `people[]` | rights: holder; country; foreignControlled; govt; kind (Elect or appoint directors; Remove directors; Appoint or remove officers or managers; Veto or consent over decisions; Binding authority to act for the entity; Other power over decisions or activities; Observer or attendance right; Information right); seats (for elect/appoint); decisions; basis (Ownership or voting rights; Governance documents; Contract, side letter or investor rights; Debt covenant; Informal or oral understanding; Other); acts ('', Alone, Only with consent of others); consentForeign; waived | Q3, Q4, Q5 |
| L3 Key management personnel and L4 Senior management official | `people[]` (mixed) | name; title; citizenship; immigration; residesUS ('', Yes, No); clearance (SF 328 `CLEARANCE`); roles {director, committee, officer, manager, smo, fso, itpso, otherKmp, observer}; requiresPCL; appointedBy; appointedByForeign; foreignRole (position with, or consultant or representative for, a foreign person); foreignRoleParty; foreignAddress (address of that foreign person; added in build slice S4 because the SF 328 Q8 instructions require it [sf328.md §3 Q8], OD-6); foreignRoleCountry; reportsToForeign; reportsToParty; heldAt | Q3, Q4, Q8 |
| L5 Corporate structure | `parents[]`, `affiliates[]` (mixed) | parents: name; level (Immediate, Intermediate, Ultimate); country; foreignControlled; govt; pctOfEntity (voting share it controls in the entity, directly or indirectly); clearance (Cleared, Excluded, Not cleared); managesEntity. affiliates: name; relation (Subsidiary, Affiliate, Joint venture); country; address; foreignControlled; owner (which family member holds it); pctOwned; cleared; cage; purpose; controlling; techShare | Q1, Q2, Q4, Q5 |
| L6 Organizational structure | `segments[]` | name; kind (Division, Branch office, Business unit, Location); cage; cleared; performsClassified; separation (None, Physical, Organizational, Physical and organizational); sharesFacilitiesWithForeign; sharesNetworksWithForeign | none (ORG rules) |
| L7 Foreign debt | `debts[]` (foreign only) | SF 328 debt fields (creditor, country, kind, amount, collateral, convertible, conversionPct, inDefault, controlCovenant) plus role (Borrower, Surety, Guarantor, Other); lenderForeignControlledUS; pledgedEquity; foreignControlled; heldAt | Q4, Q5, Q6 |
| L8 Foreign revenue share | `revenue` | fiscalYear (last completed); totalForeignPct; sources[] {name, country, address, pct, nature, foreignControlled, heldAt}; in scenarios only: basis (Projected, Actual) | Q5, Q7a, Q7b |
| L9 Contracts and agreements | `arrangements[]` (foreign only) | SF 328 arrangement fields (party, country, address, nature, pctIncome, tech, sensitive, exportCtl, usgSupplier, usgDetail, substantial) plus kind (Contract, Agreement, Understanding, Grant, Side letter, Arrangement, License, Supply, Service, Partnership or joint venture, Other); form (Written, Oral, Implied); foreignControlled; heldAt | Q5 |
| Other factors | `otherFactors[]` | description; party; country | Q9 |

The SMO lever (L4) is the person in `people[]` with role `smo`; it has its own step because KMP-01 and KMP-02 turn on it. A person whose only role is `observer` is not in a management position (Q3-02, OD-4).

`heldAt` names the family member or segment where an item sits (blank means the entity). The engine ignores it when deciding answers (I-6); it exists so ORG-01 can show that moving an item changes nothing.

### 2.4 Shared conventions

- **Foreign.** A row is foreign when its country or citizenship has no U.S. token, or `foreignControlled` is true (an entity controlled by a foreign person is a foreign person [S12 §800.224(b); S01 Definitions]). Every list that has `foreignControlled` also has `controlledBy` and `controllerCountry`. The **effective country** of a row is `controllerCountry` when `foreignControlled` is true, otherwise `country`; aggregation (Q1-D2) and the export use it, because the SF 328 tool decides foreignness from the country text and asks for "the country of whoever controls it". The U.S. test is the SF 328 tool's `isUS()` with its `US_TOKENS`, copied unchanged, so both tools classify the same text the same way; a dual national holding U.S. citizenship is not foreign (I-8). Blank is never U.S.: it is unknown (DATA-05).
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
adoption = { date,                                       // ISO; not in the future (DATA-02)
             attest: { confirmed: true, textVersion, text, byName, byTitle, at },
             adoptedAt, baselineHash,                     // SHA-256 of the baseline when adopted
             snapshot: { state, evaluation } }            // frozen; export reads only this
```

Attestation text (version 1, stored verbatim with the record):

> I attest that every change in this scenario has taken effect as of the adoption date; that the structure recorded here is the structure actually adopted; and that no side letter, understanding or other arrangement keeps a foreign person's ownership, control or influence outside what is recorded. I understand that the SF 328 is certified under 18 U.S.C. 1001 and that DCSA decides whether the entity is under FOCI.

An adopted scenario is read-only. "Reopen as draft" clears `adoption` with an audit entry, as the SF 328 tool's "Reopen as draft" does. Editing the baseline afterwards does not change the snapshot; ADP-04 warns.

### 2.8 Next baseline

"Start next baseline from this adopted scenario" creates a new record whose baseline is the adopted snapshot state, with `parentId` set and an audit entry. The earlier record is untouched. This is the SF 328 tool's `startNext()` pattern. Built in slice S11: `asOf` is the adoption date; every completeness confirmation, scenario and reviewed warning is cleared, so each area must be confirmed again for the new date; the earlier audit is not copied; revenue is the Q7 revenue used by the adopted snapshot, as in the export.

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
3. Otherwise the item is **No**.

Yes wins over Undetermined: recorded data that answers Yes stands even when the area is not yet confirmed.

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

The full list, with ID, severity, rule, firing condition, why and reference, is `docs/design/rules.md` (98 rules: 24 errors, 25 warnings, 49 notes, of which 22 are derivations).

**Shape (reused).** Each rule is data, registered with the SF 328 tool's `rule(id, sev, area, title, why, ref, check)`, where `check(ctx)` returns findings `{msg, go, key}`. Derivation rules add `item: '<key>'`. `validate()`, `tally()` and warnings marked reviewed with a note (`dismissed[key]`) are copied from the SF 328 tool. The generated catalog `02_DOCS/FOCI_Rule_Catalog.md` is produced from the build by the SF 328 tool's `make_rule_catalog.py`/`dump_rules.js` approach.

**Severity.** Error blocks adoption and therefore export; the result is labeled provisional while errors are open. Warning needs a human decision and can be marked reviewed with a note. Note is information. Reporting duties are warnings so they cannot be silently cleared without a note.

**Grounding.** Every row cites a research source and pinpoint, except tool data checks ("Tool data check", no regulatory claim, as in the SF 328 tool) and product safeguards, which also cite their regulatory anchor. Anything the research does not support is in section 17, not in the table.

---

## 5. Outcome logic

Let **B** be the set of baseline items that are Yes and **S** the set of scenario items that are Yes. Tiers are compared by rank (T0 < T1 < T2 < T3 < T4), first on `high`, then on `low` (section 7). Apply these steps in order; the first that matches decides.

1. **Incomplete.** Any baseline or scenario item is Undetermined, or any substance-check answer is blank or stale (SC-00). Show "Cannot classify yet" and the causes. No class.
2. **Negated.** S is empty **and** every substance-check answer is No. Any Yes or Unsure on the substance check blocks this step.
3. **Adds FOCI indicators.** S contains an item not in B, or the scenario tier is higher than the baseline tier. (A scenario that removes some items while adding others falls here; the result page lists both.)
4. **Reduced.** B minus S is not empty, or S equals B and the scenario tier is lower.
5. **Not reducible by restructuring.** Everything else: S equals B and the tier is unchanged. (Includes an empty scenario on a baseline with any Yes, and a scenario whose items are all No but whose substance check has a Yes or Unsure while the baseline was already all No.)

While any Error finding is open, the class is shown with "Provisional: N errors open". Adoption requires no open errors, so an adopted scenario always has a final class.

Display labels and the fourth class are OD-1. Every class line is followed by its definition, and Negated always carries: "Negated is this tool's term for a structure in which every SF 328 item is No and the substance check found nothing. It is not a finding that the entity is free of FOCI, and it is not negation in DoD's sense, which refers to voting trust and proxy agreements [S05 Glossary Part II]."

---

## 6. Substance check

Asked on every scenario, including the empty one, about the structure as it would stand after the changes. Answers: Yes, No, Unsure; a note is required for Yes and Unsure. **Any Yes or Unsure blocks Negated** (section 5, step 2). Answers are tied to `scenario.revision`; any change to the scenario marks them stale until re-confirmed (SC-00).

A Yes must also be reflected in the recorded structure, so that the exported answers agree with it: each question has a consistency rule (Error) that fires when its Yes is not reflected.

| # | Question | A Yes means | Must be reflected as | Rule | Basis |
|---|---|---|---|---|---|
| SC-1 | Alongside this scenario, does any side letter, understanding (written or oral, express or implied) or other arrangement with a foreign person exist or is one proposed, including one that keeps, restores or compensates for something the scenario removes? | An arrangement within Q5's own words exists. | An arrangement in L9, so Q5 is Yes (and a right in L2 if it carries a power). | SC-01 | S01 Q5; Definitions "Arrangement", "Understanding" |
| SC-2 | After these changes, does any foreign person hold a right, in governance documents, a contract, an investor or lender agreement or informally, to veto, block, approve or consent to any decision of the entity, or to require it to act or not act? | A power over decisions exists. | A foreign right of kind veto or consent in L2, so Q4 is Yes. | SC-02 | S01 Q4; Instructions Q4 and NOTE; OD-5 |
| SC-3 | Does any foreign person, or anyone appointed by or acting for one, attend governing-body or committee meetings or receive board materials as an observer, adviser or similar, and could that person affect the entity's decisions (for example by being consulted, or able to delay, recommend or object)? | Influence through a seat that is not a vote. | An observer right in L2, and Q4 or Q9 Yes. | SC-03 | S01 Definitions "Influence"; Q9; G11; OD-4 |
| SC-4 | Does any person hold shares, votes, a board seat or an office as nominee, proxy, trustee or agent for a foreign person, or under a foreign person's direction? | Ownership or a position is held for a foreign principal. | The beneficial owner in L1 (`nominee`, `beneficialOwner`), or a foreign elect/appoint or binding-authority right in L2. | SC-04 | S01 Q1; Definitions "Beneficial Owner", "Nominee Share", "Proxy"; S12 §800.224(b) |
| SC-5 | Does the entity depend on a foreign person for funding, credit, guarantees, revenue or other financial support it needs to operate, including support proposed to replace what the scenario removes? | Financial dependence on a foreign person. | Debt (L7), revenue (L8), an arrangement (L9) or an other factor, so Q5, Q6, Q7 or Q9 is Yes. | SC-05 | S01 Q6, Q7; S03 §117.11(d)(1)(iii), (d)(2)(iv)(C) |
| SC-6 | Does any U.S. officer, director, manager or employee report to, take direction from, or need the approval of a foreign person (including officers of a foreign parent or affiliate) on the entity's business? | A foreign person can direct the entity's people. | `reportsToForeign` or `foreignRole` on that person (L3), so Q4 or Q8 is Yes. | SC-06 | S01 Q4, Q8 |
| SC-7 | Do any of this scenario's changes move a foreign person's power or interest into a different form (for example shares into debt, options or a trust; a board seat into an observer or adviser role; a direct holding into an intermediary; an office into a consulting agreement) while that person keeps the ability to direct or influence the entity? | Foreign control kept in a new form. | Q4 or Q9 Yes, with the new form recorded in its lever. | SC-07 | S05 Encl. 3 para 3.a; S01 Instructions Q4 NOTE; S12 §800.224(b) |
| SC-8 | Does any foreign person hold an option, warrant, conversion right, buy-back, reversion or other right that would give, restore or increase ownership or control on an event or at its choice? | Contingent control or ownership. | `contingent` on an owner (L1) or a convertible debt (L7). | SC-08 | S01 Q1 ("subscribe"); Instructions Q4 NOTE, Q6 |

SC-09 (Error) blocks adoption while any answer is Unsure.

---

## 7. Instrument tier indication

### 7.1 Principle

Part 117 contains no numeric thresholds for choosing an instrument; selection language is permissive and the CSA decides [reg_117_foci.md §4; S03 §117.11(d)(2)]. DoDM V2 says its descriptions are not criteria mandating selection and DSS may reject or modify any plan [S05 Encl. 3 para 3.d(3)]. The tool therefore derives the tier only from the qualitative triggers in 117.11(d)(2), using facts the user records. The only number it uses beyond the form's own thresholds is "more than 50% of the vote", taken from the 117.3(b) definition of parent (I-2). Wherever that number decides a tier, the result says: "The tool reads more than 50% of the vote as effective ownership or control, from the 32 CFR 117.3(b) definition of parent. No source defines 'effectively owns or controls'." No other numeric heuristic is used (OD-3).

### 7.2 Facts

| Fact | True when |
|---|---|
| MAJ (effectively owns or controls) | one foreign owner or one `affiliateGroup` holds more than 50% of the vote; or a parent is foreign or foreign-controlled; or foreign elect/appoint rights cover more than half of `board.votingSeats` |
| REP (entitled to board representation) | a foreign right of kind Elect or appoint directors exists; or a director has `appointedByForeign` true |
| CTRL (other control) | a foreign right of kind Veto or consent, Binding authority, Appoint or remove officers or managers, Remove directors, or Other power; a debt with `controlCovenant`; a person with `reportsToForeign` |
| AGG | all foreign voting together exceeds 50% without one holder or group doing so |
| OWN | Q1 is Yes |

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

The hash follows the SF 328 tool's backup rule (hash of `JSON.stringify` of the parsed content): it detects damage and hand edits, not authorship. `reasonHint` is `initial` for uncleared entities and `material` for cleared ones; `changeSummary` lists each op's lever, action and note plus each changed item. Neither is placed into the SF 328 record; the importer offers them.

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
| holdings[] | affiliates organized abroad: {name, country, address, pct: pctOwned, owner, mgmtOwned: false, mgmtDetail: '', jv, purpose, controlling, techShare} |
| mgmtForeign[] | foreign persons in management positions: {name, title, roles (role names joined), citizenship, immigration, status: clearance, ties: ''} |
| controls[] | foreign rights except observer and information rights, plus one row per `reportsToForeign` person: {person, title: '', citizenship: effective country, authority (kind and decisions), basis, consent: acts, consentForeign}. Basis map: Debt covenant to "Contract, side letter or investor rights"; Informal or oral understanding to "Other" with the authority text prefixed "Informal or oral understanding:" |
| arrangements[] | L9 rows, plus one row each for contract-based rights, debts and revenue sources, so a derived Q5 Yes is supported: {party, country, address, nature, pctIncome, tech, sensitive, exportCtl, usgSupplier, usgDetail, substantial} |
| debts[] | L7 rows: {creditor, country, kind, amount, collateral, convertible, conversionPct, inDefault, controlCovenant} |
| revenue | the revenue used for Q7: {fiscalYear, totalForeignPct, sources[{name, country, address, pct, nature}]} |
| individuals[] | people in a management position (any role other than observer only) with `foreignRole`, the same set that makes Q8 Yes: {name, title, citizenship, immigration, status, foreignInterest: foreignRoleParty, foreignAddress, jobForeign: foreignRole}; other statement fields blank (OD-6) |
| explain['9'] | the user's own `otherFactors` descriptions, one per line |
| explain['5'] | only when Q5 is Yes solely through Q5-D5 (joint-venture technology sharing), so no arrangement row exists: a factual statement built from the recorded joint-venture facts (party, country, technology shared), never advice. Added in build slice S11 after the S10 cross-tool run showed the SF 328 tool's Q5-05 warning. No other `explain` key is filled |
| not exported | id, status, created, updated, `explain` keys other than 9 and 5, addressed, docs, financials, remarks, cert, dismissed, audit; rows carry no ids |
| all rows | every `country` or `citizenship` field carries the effective country (2.4) |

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

---

## 11. Security posture

Reuses the SF 328 tool's posture [`02_DOCS/SF328_Tool_Security_Fact_Sheet.md`], simplified because there is no PDF library and no embedded form.

- **One offline HTML file**, one inline `<script>` block, no third-party code, no remote fonts, scripts, images or links (citations are plain text, never hyperlinks).
- **CSP**, identical to the SF 328 tool's: `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'`. No `'unsafe-eval'`.
- **No dynamic code**: no `eval`, `new Function`, string `setTimeout`/`setInterval`, `import()`, service worker, or network API (`fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `EventSource`, `importScripts`). Tested in the source (T1) and in a real browser (T14).
- **Escaping**: all user text reaches the page through `esc()` or `textContent`; dialogs use the SF 328 tool's `uiConfirm`/`uiPrompt`, which set `textContent`; buttons use `data-act` attributes with delegated listeners, never inline handlers built from data.
- **Storage**: IndexedDB `foci_prep_tool`, store `records`, with the SF 328 tool's `localStorage` fallback and its notice in About. Settings in `localStorage`. Not encrypted (OD-10).
- **Backup and restore**: format `foci-prep-tool-backup`, with record count and SHA-256, refused on mismatch before anything is shown; newer-replaces-older merge; `stripBad()` and `normalizeRecord()` on every imported record. All reused from the SF 328 tool. New: files over 20 MB are refused before parsing.
- **Exports** are written only on the user's click, through the SF 328 tool's `downloadBytes()`. ADP-05 reminds that a filled SF 328 is CUI [S01 header].
- **Printing** uses `window.print()` with a print stylesheet; no PDF code.

---

## 12. UI flow

Layout and components follow the SF 328 tool: dashboard cards, a step bar, a findings panel beside each step, toast, modal dialogs, light and dark themes.

1. **Dashboard.** Disclaimer banner; entity cards (name, clearance status, scenario count, error and warning chips, adopted scenarios); New entity; Full backup; Import backup; Settings.
2. **Entity: baseline steps.** Profile, then L1, L2, L3, L4, L5, L6, L7, L8, L9, Other factors. Each step has its tables, a completeness checkbox (2.5) and the findings panel.
3. **Baseline evaluation.** The ten items with answers and reasons, tier indication, 117.11(b) factors, findings, statements and disclaimer. No outcome class (that needs a scenario).
4. **Scenarios list.** Creation order only; New scenario; each card shows status, class and tier (never sorted or highlighted by them).
5. **Scenario: Changes.** For each lever, the baseline rows with Change and Remove, and Add. The resulting row shows added, changed or removed markers and the user's note.
6. **Scenario: Substance check.** SC-1 to SC-8, each with Yes, No, Unsure and a note; a Confirm button records the revision; a stale banner after any change.
7. **Scenario: Result.** Required statements first; outcome class and its definition; the ten-item diff table; remaining 117.11(b) factors; tier indication with the cost line; Reporting panel; findings; disclaimer. Actions: Print report, Mark adopted, Export (adopted only), Reopen as draft (adopted only), Set aside.
8. **Compare.** Baseline and each scenario in columns (creation order): ten items, class, tier.
9. **Adopt dialog.** Adoption date; the attestation text with a checkbox; name; title; statements. Refuses while errors are open, naming them.
10. **Export dialog.** What will be exported, ADP-05, statements; download.
11. **Start next baseline** from an adopted scenario (2.8).
12. **Settings and About.** Theme, layout, release, form edition, storage mode, and the research basis: date, library release, and that DCSA web pages could not be read (G1).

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

`build_release.py` (adapted from sf328-ref): refuses CR line endings; requires `RELEASE_VERSION` to match `<title>` and the header label; requires the CSP meta to equal the pinned string; refuses a second script block, `<script src`, `href="http`, `url(http` and `@import`; writes the release byte-for-byte reproducibly; `--check` rebuilds in memory and compares. There is nothing to embed, so no pinned hashes beyond the CSP.

Reused CI steps (later): syntax-check every script block (`check_scripts.py`), `build_release.py --check`, the regression suite, the browser smoke test, the rule catalog matches the build, and the catalog's IDs and severities match `docs/design/rules.md`. Release with a build-provenance attestation, as sf328-ref does, only after Gate 2.

---

## 14. Test plan

Harness reused from `sf328_regression.js`: load the built file in jsdom with fake-indexeddb and Node's Web Crypto injected before parse; `t`/`ta` with timeouts; drive the UI with real events; PASS/FAIL count and exit code; the tested file's SHA-256 printed first. Fixtures use only fictitious data. A clean fixture passes every Error rule; each case changes one thing.

| # | Area | Must cover |
|---|---|---|
| T1 | Shipped file | one script block; CSP equals the pinned string; no `eval`, `new Function`, string timers, `import()`, network API or external URL; version agrees with name |
| T2 | Rule table | unique IDs; every rule has severity, title, why and reference; none throws on a blank record; build IDs and severities equal `docs/design/rules.md` |
| T3 | Every rule | fires on its case **and** does not fire on the clean fixture (one positive and one negative case per rule) |
| T4 | Boundaries | 4.99/5 (Q1, Q7a); 9.99/10 (Q2); 14.99/15 (Q7b); 50/50.01 voting (Q4-D4, MAJ); dual national; same country versus different countries; affiliated group; foreign-controlled U.S. entity; U.S.-organized affiliate for Q2 |
| T5 | Engine | each op type; order; orphans (ADP-03); whitelist refuses other paths and prototype keys; baseline unchanged after apply; Undetermined from unconfirmed areas and blank inputs; Yes wins over Undetermined; projected revenue leaves Q7 alone; actual revenue for a new fiscal year changes it; a waived right still counts; moving `heldAt` changes nothing |
| T6 | Outcome | every step of section 5; each SC question's Yes alone blocks Negated; Unsure blocks Negated; a stale check gives Incomplete; an added item gives Adds even with removals; a tier-only drop gives Reduced; provisional label with open errors |
| T7 | Tier | each row of 7.3 and each range; overlays TIER-07 to TIER-10; cost slot empty shows TIER-11; an uncited cost entry is dropped and fails |
| T8 | Statements | the three statements and the disclaimer, verbatim, on every view listed in section 9 and in the export JSON |
| T9 | Reporting | each REP rule fires for cleared and never for uncleared; ELIG rules the reverse; REP-08 present whenever any REP warning is; no reporting text matches a number followed by "day" |
| T10 | Never suggest | phrase lint over rule titles, reasons, message templates and UI strings (for example "to make", "would become No", "consider removing", "you could", "instead,", "try "); no control creates an op except the user's add, change and remove; scenario order never depends on class or tier |
| T11 | Adoption and export | export refused for draft, set aside, missing or future date, unconfirmed attestation, missing name or title, open errors, Undetermined items, stale substance check; adopted scenario read-only; reopen clears adoption with audit; export reads the snapshot, not the live record; envelope fields and hash verify; `sf328Record` keys are a subset of the SF 328 tool's `blankRecord()` and its option values are in the SF 328 vocabularies; cert absent. Optional local section when `SF328_REF` points to the clone: run the SF 328 tool's `normalizeRecord()` and `validate()` on the export and require none of Q1-01, Q1-02, Q2-01, Q3-01, Q3-05, Q4-01 to Q4-04, Q5-01, Q6-01, Q7-01, Q7-03, Q7-04, Q8-01 |
| T12 | Storage and backup | IndexedDB round trip and reload; `localStorage` fallback; backup hash and count refusal; tampered file refused; prototype keys stripped; newer replaces older; over-size file refused |
| T13 | Escaping | hostile names render as text on the dashboard, tables, findings, results, compare, dialogs and print view |
| T14 | No network | jsdom: `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` replaced by recorders; a full UI walk-through ends with zero calls. Browser smoke (reused): a page `fetch` is blocked by the CSP; no load errors, exceptions or console errors |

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

---

## 16. Owner decisions needed at Gate 1

**Approved by the owner on 2026-12-12: all twelve recommendations** (OD-1 (b), OD-2 (a), OD-3 (a), OD-4 (a), OD-5 (a), OD-6 (a), OD-7 (a), OD-8 (a), OD-9 approve all, OD-10 (a), OD-11 (a), OD-12 (a)). Gate 1 is passed; the build follows section 15.

1. **OD-1 Outcome labels and a fourth class.** The product's three classes do not cover a scenario that adds FOCI (for example a new foreign investor), and two labels can mislead: DoD uses "negation" for voting trust and proxy agreements [S05 Glossary], and "Not reducible by restructuring" claims something about every possible restructuring, while the tool can only judge this one. Options: (a) keep the three labels and add "Adds FOCI indicators"; (b) as (a), but display "Not reduced by these changes" for the last class; (c) three classes only, with increases shown as "Not reducible". **Recommend (b)**, with the Negated definition line in section 5 in every case.
2. **OD-2 Material-change triggers (ISL 2009-03).** No current definition of "material change" was found; the only matrix is expired ISL 2009-03, keyed to the ten-question form, and its revenue figure no longer matches the form [S10; G4; OQ-2]. Options: (a) treat any answer change as a likely material change (REP-04) and any other change in FOCI facts as "check CSA guidance" (REP-05), using no ISL numbers; (b) as (a), and also show the ISL 2009-03 rows labeled "expired, for reference only"; (c) use the ISL numbers as live triggers. **Recommend (a).** (c) would present a withdrawn rule as current.
3. **OD-3 Percentage-to-instrument heuristic.** Part 117 has no numeric thresholds for instrument choice [OQ-3]. Options: (a) qualitative triggers only, with "more than 50% of the vote" from the 117.3(b) parent definition as the single number, and ranges where the facts do not settle control (section 7); (b) add tool-defined percentage bands, labeled as the tool's own heuristic; (c) no tier at all. **Recommend (a).**
4. **OD-4 Observers.** No source mentions observers [G11; OQ-6]. Options: (a) an observer is not a governing-body member for Q3 and does not by itself make Q4 Yes; the observer right is an arrangement (Q5) when held by contract, and SC-3 must be answered, a Yes requiring Q4 or Q9; (b) treat any foreign observer seat as Q4 Yes; (c) treat it as Q9 Yes. **Recommend (a)**: it follows the form's words and still blocks Negated when the observer has influence.
5. **OD-5 Vetoes and negative control.** Neither term appears in Part 117, the form or DoDM V2; Q4 covers "power ... to control or direct any decisions", by contract or other means [OQ-6]. Options: (a) any foreign veto or consent right makes Q4 Yes (Q4-D2); (b) mark Q4 Undetermined for the user to settle; (c) exempt minority protections by borrowing 31 CFR 800.208(c), which the form does not incorporate. **Recommend (a)**; it also matches the SF 328 tool, whose Q4-02 rule errors on veto rights with Q4 answered No, so the export will not contradict the importer.
6. **OD-6 Statement of Full Disclosure and Schedule 13D conflicts.** REV. 7/2026 still carries the Statement; the October 2026 newsletter says it is retired, and also that Schedules 13D and 13G are no longer required for Q1, while 117.8(c)(7)(v) still says to forward a 13D [OQ-7]. Options: (a) export Q8 persons into the SF 328 tool's `individuals[]` with only the fields Q8's instructions require, leave Statement-only fields blank, and show REP-13 on the 13D point; (b) export Q8 persons only in `evaluation`; (c) wait for DCSA. **Recommend (a)**; the SF 328 tool owns whether the Statement is printed.
7. **OD-7 dcsa.mil unreachable.** DCSA's FOCI and mitigation pages returned HTTP 403 [G1]; their guidance on instruments, durations, fees, and possibly material change and changed-condition reporting, is not represented. Options: (a) build to the current research; show the research date and this gap in About; before Gate 2, the owner saves the pages through a normal browser into the library and the researcher re-checks the rule list; (b) hold the build until the pages are read; (c) proceed without a re-check. **Recommend (a).**
8. **OD-8 Form revision.** The tool follows SF 328 REV. 7/2026, as the SF 328 tool does; REV. 5/2025 also exists, whether DCSA still accepts it is unknown, and the "DRAFT / SAMPLE" header text in the form's template is unexplained [OQ-12, OQ-17; G2, G3]. Options: (a) follow REV. 7/2026, show the edition on every result and in the export, importer refuses a mismatch; (b) support both revisions. **Recommend (a).**
9. **OD-9 Approve the interpretations as a set.** Section 17.1 lists I-1 to I-9, each a reading of form or regulation text where no source states the rule directly (for example, foreign revenue and foreign debt make Q5 Yes; projected revenue does not change Q7). Options: approve all; or approve with named exceptions, each of which becomes an Undetermined answer the user must settle. **Recommend approve all.**
10. **OD-10 Sensitive data at rest.** A filled SF 328 is CUI (PROPIN, FEDCON) [S01 header; OQ-13], and this tool holds the same facts plus planned transactions. Options: (a) the SF 328 tool's posture: no encryption, a clear notice, handling left to the organization; (b) add passphrase encryption for storage and backups (new cryptographic code, more to review, a lost passphrase loses data). **Recommend (a)** for v1.
11. **OD-11 Export content.** Options: (a) export derived answers and the supporting tables, imported as a draft that the SF 328 tool's own rules re-check (section 10); (b) export tables only and let the user answer in the SF 328 tool. **Recommend (a)**; the import is still a draft that someone must review and sign.
12. **OD-12 Agency naming.** Part 117 says CSA, DoDM V2 says DSS, the form says Department of War [OQ-9]. Options: (a) say "DCSA" in user text, as the SF 328 tool and the product safeguards do, quoting sources as written, with one glossary line mapping the terms; (b) say "the CSA" throughout. **Recommend (a).**

---

## 17. Interpretations, design questions and research open questions

### 17.1 Interpretations adopted (approved together under OD-9)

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

### 17.2 Design questions with no source (not encoded as rules)

- **DQ-1** How an in-process entity updates an SF 328 it has already submitted. 117.8(c)(7) is written for contractors; nothing found covers in-process updates. The tool shows ELIG-02 and no duty.
- **DQ-2** Whether a cleared subsidiary's SF 328 should carry its uncleared parent's foreign items, given that the form's "Organization" includes parents [S01 Definitions] while the Handbook has the highest uncleared U.S. parent file its own SF 328 [S09 p. 46]. The tool follows the form's definition (I-6) and says so in help text.
- **DQ-3** Whether DCSA treats a board-majority appointment right as effective control when `board.votingSeats` is unknown. The tool shows a range (section 7.3, step 3).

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
| OQ-15 duration | No duration shown |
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
| CSP meta and disclaimer notice | same, lines 16 and 163 | CSP identical; notice adapted |
| `build_release.py` | `01_TOOL/` | adapted (no embedded parts) |
| Regression harness | `01_TOOL/sf328_regression.js` | structure and section-1 checks |
| Browser smoke test | `01_TOOL/browser_smoke.js` | CSP and download checks |
| Rule catalog generator | `02_DOCS/make_rule_catalog.py`, `dump_rules.js` | adapted |
| CI | `.github/workflows/verify.yml`, `.github/scripts/check_scripts.py` | later, after Gate 2 |
