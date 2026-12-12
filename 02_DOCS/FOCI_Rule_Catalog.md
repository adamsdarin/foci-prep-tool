# FOCI Prep Tool v0.1.0: rule catalog

Generated from `FOCI_Prep_Tool_v0.1.0.HTM` by `01_TOOL/make_rule_catalog.py`. Do not edit by hand; the check fails if this file and the build disagree.

Form: SF 328 (Rev. 7/2026). 9 rules: 7 errors, 1 warning, 1 note.

- **Error**: blocks adoption (and so export); the result is shown as provisional.
- **Warning**: needs a human decision; can be marked reviewed with a note kept on the record.
- **Note**: information only.

Each rule's reason and reference are the text the tool shows beside the finding. Read them against the sources; a rule that says more than its reference supports is a defect, even though nothing fails. Source IDs are defined in `docs/research/foci_sources.md`.

## Rules

### Entity

| ID | Severity | Rule | Why | Reference |
|---|---|---|---|---|
| ENT-01 | Error | Legal name entered | Reports and the export identify the entity by it; the SF 328 certification block prints the contractor name. | S01 CERTIFICATION [sf328.md §8] |
| ENT-02 | Error | Clearance status chosen | Reporting duties under 117.8(c)(7) are written for contractors with an eligibility determination; an in-process entity under FOCI is ineligible until measures are in place. The tool shows different duties for each. | S03 §117.8(c)(7); S03 §117.11(a)(3) [reg_117_foci.md §1, §7] |
| ENT-03 | Warning | Organization type chosen | Questions 5 and 7 ask more of academic institutions and non-academic non-profits. | S01 Instructions Q5, Q7 [sf328.md §4] |
| ENT-04 | Note | The highest cleared entity files a consolidated SF 328 | The highest cleared entity submits a consolidated SF 328 covering cleared subsidiaries, branches and divisions beneath it and is responsible for timely reporting of changed conditions for the chain. | S09 p. 46; S03 §117.11(c) [sf328.md §9] |

### Data and completeness

| ID | Severity | Rule | Why | Reference |
|---|---|---|---|---|
| DATA-01 | Error | Percentages are numbers from 0 to 100 | A value the tool cannot read cannot decide a threshold. | Tool data check |
| DATA-02 | Error | Dates are real; the adoption date is not in the future | An adoption attests that the changes have already taken effect. | Tool data check; Product safeguard (adoption) |
| DATA-03 | Error | Foreign equity and foreign voting totals are 100% or less | A total over 100% means a figure was mistyped or counted twice. | Tool data check |
| DATA-04 | Error | Rows in foreign-only tables are foreign persons, and a foreign-controlled row names its controller's country | These tables list foreign persons; the engine does not count a U.S. person. An entity controlled by a foreign person is itself a foreign person; its controller's country is the effective country used for aggregation and the export (DESIGN.md 2.4). | S12 §800.224(a)-(b); S01 Definitions "Foreign Person"; S03 §117.3(b) [reg_117_foci.md §9] |
| DATA-05 | Error | Citizenship or country recorded where an answer depends on it | People, parents and affiliates are mixed lists; a blank leaves Question 2, 3 or 4 undetermined. | S01 Instructions Q3; S01 Q2 [sf328.md §3, §4] |
