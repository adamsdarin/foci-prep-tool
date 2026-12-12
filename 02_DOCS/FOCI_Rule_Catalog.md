# FOCI Prep Tool v0.1.0: rule catalog

Generated from `FOCI_Prep_Tool_v0.1.0.HTM` by `01_TOOL/make_rule_catalog.py`. Do not edit by hand; the check fails if this file and the build disagree.

Form: SF 328 (Rev. 7/2026). 24 rules: 7 errors, 9 warnings, 8 notes.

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

### Question 1: foreign ownership

| ID | Severity | Rule | Why | Reference |
|---|---|---|---|---|
| Q1-01 | Warning | A fund's or trust's 5% investors or beneficiaries are identified | Where a 5% foreign owner or voting interest cannot be ascertained, DSS may find the company not eligible; a private fund may send its information directly to the CSA; the instructions ask for trust beneficiaries, trustees and settlors. | S05 Encl. 3 para 3.c(5); S01 Instructions Q1 NOTE and item (6) [reg_117_foci.md §2; sf328.md §4] |
| Q1-02 | Warning | A nominee or proxy holding names its beneficial owner | Q1 covers beneficial ownership: the true owner with power to vote or direct the vote or disposition. | S01 Q1; S01 Definitions "Beneficial Owner", "Nominee Share", "Proxy" [sf328.md §5] |
| Q1-03 | Warning | A contingent right that would reach 5% is recorded with its resulting percentage | Q1 includes subscription; the Q6 instructions ask the ownership percentage a convertible debenture would give. | S01 Q1; S01 Instructions Q6 [sf328.md §3, §4] |
| Q1-04 | Note | Foreign government ownership or control is a separate FOCI factor | It is listed on its own among the factors DCSA considers. | S03 §117.11(b)(7) [reg_117_foci.md §2] |
| Q1-D1 | Note | A foreign owner at 5% or more makes Question 1 Yes | Q1 is Yes when a foreign person directly or indirectly owns, beneficially owns or subscribes to 5% or more of any class of stock, participation interest, units or total capital commitment. | S01 Q1 [sf328.md §3] |
| Q1-D2 | Note | Same-country or affiliated holdings that reach 5% together make Question 1 Yes | The Q1 instructions ask for each interest and the overall percentage where 5% or more is held in aggregate by foreign persons from the same country or within affiliated entities (I-1). | S01 Instructions Q1 item (5) [sf328.md §4] |
| Q1-D3 | Note | A foreign or foreign-controlled parent counts as a foreign owner | A parent owns at least a majority of voting securities; an entity controlled by a foreign person is a foreign person; Q1 counts indirect ownership. | S03 §117.3(b) "Parent"; S12 §800.224(b); S01 Q1 [reg_117_foci.md §6, §9] |

### Question 2: foreign interests the organization owns

| ID | Severity | Rule | Why | Reference |
|---|---|---|---|---|
| Q2-01 | Warning | A 10% foreign interest is within Question 5's coverage | The Q5 coverage list includes subsidiaries and interests in which the organization owns 10% or more. | S01 Instructions Q5 [sf328.md §4] |
| Q2-D1 | Note | Owning 10% or more of a foreign interest makes Question 2 Yes | Q2 asks whether the organization, directly or through subsidiaries or affiliates, owns 10% or more of any foreign interest. "Foreign interest" is the 117.3(b) term (an entity organized under foreign law), so a U.S.-organized affiliate does not count here even if foreign-controlled. | S01 Q2; S01 Definitions (Foreign Interest, per 117.3(b)); S03 §117.3(b) [sf328.md §3, §5; reg_117_foci.md §9] |

### Question 4: power to control

| ID | Severity | Rule | Why | Reference |
|---|---|---|---|---|
| Q4-D4 | Note | A foreign voting majority, a foreign parent, or foreign rights to appoint a board majority make Question 4 Yes | A holder of a majority of voting securities is a parent and can control the election of the governing body (I-2). | S01 Q4; S03 §117.3(b) "Parent"; S05 Encl. 3 para 3.a [reg_117_foci.md §1, §6] |

### Organization and structure

| ID | Severity | Rule | Why | Reference |
|---|---|---|---|---|
| STR-01 | Warning | A parent holds a majority of the voting securities | 117.3(b) defines a parent that way; a minority holder belongs under owners. | S03 §117.3(b) "Parent" [reg_117_foci.md §6] |
| STR-02 | Warning | An uncleared parent of a cleared entity: exclusion or processing | DoDM V1 has parents that do not need an FCL formally excluded by board action and completing an SF 328; DCSA decides whether the parent can be excluded or must be processed. | S15 para 4.10.b; S09 pp. 36-37 [reg_117_foci.md §6] |
| STR-03 | Warning | A parent that controls or manages the entity may have to be processed rather than excluded | If the parent controls or manages the facility so that an exclusion resolution cannot be accepted, the parent must be processed for an FCL. | S09 p. 36 [reg_117_foci.md §6] |
| STR-05 | Warning | A new parent: excluded-parent SF 328 and exclusion resolutions | A change of ownership creating a new excluded parent requires that parent's SF 328; exclusion resolutions are needed when ownership or KMP changes create new excluded parents or KMP. | S07 Implementation Guidance c; S09b page:21 [reg_117_foci.md §6] |
| STR-04 | Note | A foreign ultimate parent does not provide the ultimate excluded parent package | The Handbook asks it only of the ultimate U.S. parent ("NOT required for Ultimate Parents who are foreign"). | S09 p. 37; foci_sources.md OQ-16 [reg_117_foci.md §6] |
