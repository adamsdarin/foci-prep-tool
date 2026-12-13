# FOCI Prep Tool: user manual

FOCI Prep Tool v0.1.0. For the Facility Security Officer or other preparer
working on the SF 328, *Certificate Pertaining to Foreign Interests*
(REV. 7/2026) [S01], for a cleared entity or an uncleared entity (including one
in the facility clearance process).

> **Drafting aid only. Not affiliated with, endorsed by or approved by DCSA or
> any U.S. Government agency. The SF 328, its instructions and 32 CFR Part 117
> control. Not legal advice. Everything stays in this browser on this computer;
> nothing is sent anywhere. Not accredited for classified processing: do not
> enter classified information.**

Source IDs in square brackets (S01, S03 and so on) are defined in
`docs/research/foci_sources.md`, section 1. Design decisions are named OD-n and
I-n, as in `docs/DESIGN.md`.

---

## 1. What it does and does not do

You record an entity's baseline: the facts the SF 328 asks about, organized
into nine levers and "other factors". The tool works out the ten Yes/No items
of the form (questions 1 to 9, with 7 split into a and b) [S01] for that
baseline. You then build **scenarios**: lists of real-world changes that you
enter yourself. For each scenario the tool shows which answers change and why,
runs the substance check, lists the remaining 32 CFR 117.11(b) factors, gives
an outcome class and an instrument tier indication, shows reporting warnings or
eligibility notes, and, once you adopt the scenario, exports it as a draft for
the SF 328 tool.

It does not:

- **Suggest changes.** It evaluates only what you enter. It has no optimizer,
  no generated scenarios, no ranking and no "best" marker. Scenarios are always
  listed in the order you created them. Messages state facts and sources; they
  do not tell you what to do.
- **Decide anything.** The outcome class and the instrument tier are
  indications. DCSA decides FOCI and mitigation [S03 §117.11(c)(1); S05 Encl. 3
  para 3.d(3)].
- **Show cost figures.** The research found no citable cost for any
  instrument. The tool shows none.
- **Show deadlines.** 32 CFR Part 117 gives no number of days for
  changed-condition reports [S03 §117.8(c)(7)], so the tool shows none.
- **Fill in the SF 328.** It does not fill the PDF, collect supporting
  documents, write Remarks or handle certification. The SF 328 tool does those.
- **Give legal advice**, draft agreements, or accept classified information.

### The statements shown with every result

Three statements and the disclaimer appear on the baseline evaluation, every
scenario result, the comparison view, the printed report, the adoption dialog,
the export dialog, and inside the exported file. They cannot be edited.

1. DCSA decides whether this entity is under foreign ownership, control or influence and what measures it requires. The outcome and instrument tier shown here are indications, not determinations. [S03 §117.11(c)(1); S05 Encl. 3 para 3.d(3)]
2. The SF 328 is certified under 18 U.S.C. 1001: a knowingly false, incomplete or misleading statement is a criminal offense. [S01 PENALTY NOTICE]
3. SF 328 answers must reflect the structure actually adopted, not a proposed or modeled one. [S01 CERTIFICATION; product safeguard]

The disclaimer is the boxed text at the top of this manual. It is also the
banner under the tool's header.

### Names of the agency

Names in the sources: 32 CFR Part 117 says "CSA" [S03]; DoDM 5220.22 Volume 2 says "DSS" [S05]; SF 328 REV. 7/2026 names the Department of War [S01]. This tool says "DCSA".

## 2. Opening it

Save `FOCI_Prep_Tool_vX.Y.Z.HTM` somewhere you will find it again and open it
in a current desktop browser. Nothing is installed. Keep opening the same file
from the same place: your records are kept in that browser's storage for that
file. The demonstration build (`_DEMO.HTM`) holds fictitious records only; do
not enter a real entity in it.

## 3. The dashboard

Each entity is one **record**, and its scenarios live inside it, so a backup of
a record carries everything about that entity. The dashboard lists the records
with the entity name, clearance status, scenario count, open errors and
warnings, and adopted scenarios. Buttons: **New entity**, **Open**, **Full
backup**, **Import backup**, **Settings**, and delete (after asking).

## 4. The baseline

### Entity profile

Legal name, operating name, address, CAGE code, nature of business, fiscal
year end, organization type, whether publicly traded, **clearance status**
(uncleared or cleared), and for an uncleared entity whether it is in process;
for a cleared entity whether it is the highest cleared entity in its
organization; whether it is a subcontractor; existing mitigation; whether it
requires or expects access to proscribed information; and the date of its last
SF 328. The clearance status decides whether you see reporting warnings or
eligibility notes (section 8).

### The nine levers and other factors

The baseline has one step for each lever. The nine levers are this project's
own grouping, not a source's.

| Lever | What you record |
|---|---|
| L1 | Foreign ownership percentage and chain |
| L2 | Board seats, observers, veto and negative-control rights |
| L3 | Key management personnel |
| L4 | Senior management official |
| L5 | Corporate structure (parents and affiliates) |
| L6 | Organizational structure (divisions, branch offices, locations) |
| L7 | Foreign debt |
| L8 | Foreign revenue share |
| L9 | Contracts and agreements with foreign persons |
| Other factors | Anything else a foreign person's ownership, control or influence rests on |

"Foreign only" tables (owners, rights, debt, arrangements) hold foreign
persons only. A blank country or citizenship is treated as unknown, never as
U.S. A dual national who holds U.S. citizenship is not treated as foreign.

### Completeness confirmations

An empty table cannot show that nothing exists. Each lever step ends with a
checkbox, "I have recorded every [item] in this area". An item that depends on
an area you have not confirmed, and that would otherwise be No, is shown as
**Undetermined**, not No. A blank entry the item needs has the same effect.
Scenarios inherit the baseline's confirmations and cannot change them. No class
is given while anything is Undetermined.

### Baseline evaluation

Shows the ten items with their answers and reasons, the 117.11(b) factors, the
tier indication, the findings, the statements and the disclaimer. It shows no
outcome class, because a class compares a scenario with the baseline.

## 5. Scenarios

A scenario is a list of changes **you** enter: add a row, change a row, remove
a row, or set one of a short list of fields. Each change can carry your own
note describing the real-world change. The baseline is never altered by a
scenario. On the **Changes** step each lever shows the baseline rows with
Change and Remove buttons and an Add button; the resulting row is marked as
added, changed or removed.

Revenue: a scenario's revenue figures are shown as a projection and do not
change Question 7. Question 7 changes only when you enter actual figures for a
later completed fiscal year (I-5).

The **Result** page shows, in this order: the three statements; the outcome
class and its definition; the ten-item table (item, form wording, baseline
answer, scenario answer, change, reasons); the remaining 117.11(b) factors; the
tier indication; the Reporting panel; the findings; the disclaimer. The
**Compare** view shows the baseline and each scenario in columns, in creation
order. **Print report** prints the result.

### Findings

Findings are errors, warnings or notes. An **error** blocks adoption, and so
export; while errors are open, the outcome class is shown as "Provisional". A
**warning** needs a human decision and can be marked reviewed with a note. A
**note** is information. Every finding states the reason and the source it
rests on. The full list of rules is in `FOCI_Rule_Catalog.md`.

## 6. The substance check

The substance check is asked on every scenario, including an empty one, about
the structure as it would stand after your changes. It has eight questions
(SC-1 to SC-8). Each takes **Yes**, **No** or **Unsure**; a note is required
for Yes and Unsure. They ask about:

- side letters, understandings and other arrangements with a foreign person;
- rights to veto, block, approve or consent to decisions;
- observers or advisers at governing-body meetings who could affect decisions;
- shares, votes, seats or offices held for a foreign person;
- financial dependence on a foreign person;
- people who report to or take direction from a foreign person;
- a foreign person's power or interest moved into a different form while the
  ability to direct or influence is kept;
- options, warrants, conversion rights or similar rights.

**Why any Yes or Unsure blocks Negated.** The ten SF 328 items answer only the
form's own questions. The substance check asks whether foreign ownership,
control or influence remains in a form those questions would not capture.
Because the tool cannot tell, a Yes or an Unsure keeps the scenario out of the
Negated class. An Unsure also blocks adoption. A Yes must also be reflected in
the recorded structure, so that the exported answers agree with it; an error
appears if it is not.

Your answers are tied to the current version of the scenario. Any change to the
scenario marks them **stale**, and the scenario cannot be classified until you
confirm them again.

## 7. Outcome classes and the tier indication

The first matching step decides the class.

| Displayed label | Meaning |
|---|---|
| Cannot classify yet | The tool cannot classify this scenario until every SF 328 item is determined for the baseline and for the scenario, and the substance check is answered and confirmed for the current version of the scenario. |
| Negated | Every SF 328 item is No in this scenario, and the substance check is complete, current and has only No answers. |
| Adds FOCI indicators | An SF 328 item that is No in the baseline is Yes in this scenario, or the instrument tier indication is higher than the baseline's. Items the scenario clears are listed as well. |
| Reduced | An SF 328 item that is Yes in the baseline is No in this scenario, or the Yes items are the same and the instrument tier indication is lower. The scenario does not add a Yes item. |
| Not reduced by these changes | The Yes items are the same as the baseline's and the instrument tier indication is unchanged. This describes only the changes entered in this scenario. |

Every class line is followed by its definition. Negated always carries this
line:

Negated is this tool's term for a structure in which every SF 328 item is No and the substance check found nothing. It is not a finding that the entity is free of FOCI, and it is not negation in DoD's sense, which refers to voting trust and proxy agreements [S05 Glossary Part II].

### Instrument tier (an indication only)

The tool derives a tier from the qualitative triggers in 32 CFR 117.11(d)(2)
[S03] using the facts you record: from "no instrument indicated", through
positive measures, board resolution, security control agreement, to special
security agreement, voting trust or proxy agreement. Where the facts do not
settle whether DCSA will find effective ownership or control, the tool shows a
range. It never chooses among a special security agreement, voting trust and
proxy agreement.

Part 117 sets no numeric thresholds for choosing an instrument [S03 §117.11(d)(2); S05 Encl. 3
para 3.d(3)]. The one number the tool uses is "more than 50% of the vote", from
the 32 CFR 117.3(b) definition of parent [S03], and wherever it decides a tier
the result says: "The tool reads more than 50% of the vote as effective
ownership or control, from the 32 CFR 117.3(b) definition of parent. No source
defines 'effectively owns or controls'." Every tier display carries: "Indication
only. 32 CFR 117.11 sets no numeric thresholds for choosing an instrument; DCSA
decides and may require a different or additional measure."

**No cost figures are shown.** No citable source for any instrument's cost was
found, and the result says so.

## 8. Reporting and eligibility

The **Reporting** panel appears on the scenario result, for draft and adopted
scenarios alike.

**Cleared entities** see reporting warnings tied to 32 CFR 117.8(c)(7) and the
sources around it [S03]: changes to ownership or control, to the operating
name or address, and to key management personnel; any change in an SF 328
answer, treated as a likely material change to be reported by updated SF 328
under CSA-provided guidance; discussions that may reasonably lead to effective
foreign ownership or control, and notice of negotiations (117.11(c)(2)); and
context notes on subcontractors, existing mitigation, the highest cleared
entity, CFIUS and Schedule 13D. No current definition of "material change" was
found; the only matrix found is expired ISL 2009-03 [S10], and the tool does
not use its figures. No deadline is shown, ever.

**Uncleared entities** see no 117.8(c)(7) warnings. For an entity in process
that has any Yes item, an eligibility note explains 32 CFR 117.11(a)(3) [S03].
A second note states that the sources do not cover updating an SF 328 that has
already been submitted while in process.

## 9. Adoption

A scenario becomes final only when you **adopt** it. The Adopt dialog asks for:

- the **adoption date**, which cannot be in the future;
- your **name** and **title**;
- the **attestation**, with its checkbox. Its text (version 1) is stored with
  the record:

> I attest that every change in this scenario has taken effect as of the adoption date; that the structure recorded here is the structure actually adopted; and that no side letter, understanding or other arrangement keeps a foreign person's ownership, control or influence outside what is recorded. I understand that the SF 328 is certified under 18 U.S.C. 1001 and that DCSA decides whether the entity is under FOCI.

Adoption is refused while any error is open, and the dialog names the errors.
Adopting freezes a snapshot of the evaluation. An adopted scenario is
read-only, and editing the baseline afterwards does not change the snapshot (a
warning says so).

**Reopen as draft** clears the adoption, with an audit entry, so you can edit
again. **Set aside** marks a scenario you are not pursuing.

## 10. Export

The Export button exists only on an adopted scenario. The export refuses
unless all of these hold: the scenario is adopted; the adoption date is a valid
date not after today; the attestation is confirmed with a name and title; and
the snapshot has no open error and no Undetermined item. Each refusal names its
reason. The export reads only the frozen snapshot, never the live record.

The file is a JSON handoff for the SF 328 tool, with form edition
SF 328 (Rev. 7/2026), the evaluation, the three statements and the disclaimer,
and a SHA-256 of its payload. It is **CUI when it holds a filled SF 328's
facts**: handle it as you would the SF 328 [S01 header]. The tool reminds you
when you export.

### What the SF 328 tool will still need

**The export is a draft.** When the SF 328 tool imports it (that importer is not
yet built), it creates a draft record, never a signed one, and its own rules
re-check everything. Left for you to complete there:

- the submission reason and the explanation of any change (the export carries a
  hint and a change summary for you to use);
- the financial fields, the supporting documents, Remarks and certification;
- the Statement of Full Disclosure fields. The export fills only the Question 8
  fields that the form's Question 8 instructions require and leaves the rest
  blank (OD-6, OD-11). The SF 328 REV. 7/2026 still carries the Statement; the
  October 2026 newsletter says it is retired, so the SF 328 tool decides
  whether it is printed [S01; S08].

## 11. The next baseline

**Start next baseline from this adopted scenario** creates a new record whose
baseline is the adopted structure, linked to the earlier record, which is left
untouched. The new baseline's date is the adoption date. Every completeness
confirmation, scenario and reviewed warning is cleared, so you must confirm
each area again for the new date. The earlier audit trail is not copied.
Revenue is the Question 7 revenue the adopted snapshot used.

## 12. Backup and restore

Records are kept only in this browser, for this file, on this computer.
Clearing the browser's site data deletes them. **Take a Full backup** before you
clear your browser, change computers or move to a new version.

A backup is a JSON file. It is **CUI and unencrypted** (OD-10): store it as you
would the SF 328 itself. **Import backup** checks the file first and refuses,
before showing anything, a file that is not a backup, whose record count is
wrong, whose contents changed after it was made, or that is larger than 20 MB.
It then asks before it acts:

- records you do not have are added;
- a record newer in the backup than yours replaces yours;
- a record the same age or older than yours is left alone.

The integrity check catches damage and hand edits. It is not a signature:
import only backups you made or received through a channel you trust.

## 13. Form edition and research basis

The tool follows **SF 328 REV. 7/2026** and shows that edition on every
result and in the export (OD-8). REV. 5/2025 also exists; whether DCSA still
accepts it is unknown, and the SF 328 tool is expected to refuse an export for
a different edition.

The research behind the rules was done on **2026-12-12**, against library
release `policy-nisp-20261210-fr-2026-25027`. **Known gap (G1, OD-7):** DCSA's
own FOCI and mitigation web pages and the news article on the updated SF 328
could not be read (HTTP 403 on 2026-12-12). DCSA's web guidance on mitigation
instruments, durations and fees, and any DCSA statement on material change, is
therefore not represented, except through library copies. **Settings → About**
shows the research date and this gap. Before any release, the owner is to save
those pages into the library and have the rule list re-checked.

## 14. Settings and where the data goes

**Settings** holds the theme (light or dark), the layout, and the About page
(release, form edition, storage mode, research basis). Nothing is sent
anywhere: a Content-Security-Policy in the file blocks every network request.
Files leave the browser only when you press an export, print or backup button.
See `FOCI_Prep_Tool_Security_Fact_Sheet.md`.
