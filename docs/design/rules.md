# FOCI Prep Tool: rule list (design, for Gate 1)

Part of `docs/DESIGN.md` (section 4). This is the specification the build must match; once built, `02_DOCS/FOCI_Rule_Catalog.md` is generated from the build and a test compares its IDs and severities with this file (DESIGN.md section 14).

## How to read this table

- **Severity.** Error: blocks adoption (and so export); the result is shown as provisional. Warning: needs a human decision; can be marked reviewed with a note kept on the record. Note: information. Internal codes are `error`, `warn`, `info`, as in the SF 328 tool.
- **Derivation rules** (IDs with `-D`) are Notes. When one fires, it sets an SF 328 item to Yes and its message is the reason shown beside the answer (DESIGN.md section 3.2).
- **Scope.** B baseline evaluation; S scenario evaluation; A adoption or export; C cleared entities only; U uncleared entities only. Unmarked rules run in B and S.
- **Reference.** Source IDs are defined in `docs/research/foci_sources.md` section 1; the bracket names the research file and section that records the pinpoint. "Tool data check" marks an integrity check that makes no regulatory claim (the SF 328 tool uses the same label). "Product safeguard" marks a non-negotiable rule set by the owner; its regulatory anchor follows it.
- Interpretations (I-n), owner decisions (OD-n) and design questions (DQ-n) are in DESIGN.md sections 16 and 17. A rule that depends on one says so.
- Messages state facts and their source. No message may tell the user what to change to alter an answer (DESIGN.md section 1).

## Entity

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| ENT-01 | Error | Legal name entered | `entity.legalName` blank | Reports and the export identify the entity by it; the SF 328 certification block prints the contractor name. | S01 CERTIFICATION [sf328.md §8] |
| ENT-02 | Error | Clearance status chosen | `entity.clearance` blank | Reporting duties under 117.8(c)(7) are written for contractors with an eligibility determination; an in-process entity under FOCI is ineligible until measures are in place. The tool shows different duties for each. | S03 §117.8(c)(7); S03 §117.11(a)(3) [reg_117_foci.md §1, §7] |
| ENT-03 | Warning | Organization type chosen | `entity.orgType` blank | Questions 5 and 7 ask more of academic institutions and non-academic non-profits. | S01 Instructions Q5, Q7 [sf328.md §4] |
| ENT-04 | Note | The highest cleared entity files a consolidated SF 328 | C; `highestCleared` and any cleared subsidiary or segment | The highest cleared entity submits a consolidated SF 328 covering cleared subsidiaries, branches and divisions beneath it and is responsible for timely reporting of changed conditions for the chain. | S09 p. 46; S03 §117.11(c) [sf328.md §9] |

## Data and completeness

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| DATA-01 | Error | Percentages are numbers from 0 to 100 | any percentage field unparsable or outside 0-100 | A value the tool cannot read cannot decide a threshold. | Tool data check |
| DATA-02 | Error | Dates are real; the adoption date is not in the future | an invalid ISO date; `adoption.date` after today | An adoption attests that the changes have already taken effect. | Tool data check; Product safeguard (adoption) |
| DATA-03 | Error | Foreign equity and foreign voting totals are 100% or less | sum over owners and foreign parents exceeds 100 | A total over 100% means a figure was mistyped or counted twice. | Tool data check |
| DATA-04 | Error | Rows in foreign-only tables are foreign persons, and a foreign-controlled row names its controller's country | a row in owners, rights, debts, revenue sources, arrangements or other factors has a U.S. country and `foreignControlled` false; or any row has `foreignControlled` true and `controllerCountry` blank | These tables list foreign persons; the engine does not count a U.S. person. An entity controlled by a foreign person is itself a foreign person; its controller's country is the effective country used for aggregation and the export (DESIGN.md 2.4). | S12 §800.224(a)-(b); S01 Definitions "Foreign Person"; S03 §117.3(b) [reg_117_foci.md §9] |
| DATA-05 | Error | Citizenship or country recorded where an answer depends on it | a person, parent or affiliate has a blank citizenship or country | People, parents and affiliates are mixed lists; a blank leaves Question 2, 3 or 4 undetermined. | S01 Instructions Q3; S01 Q2 [sf328.md §3, §4] |
| LEV-01 | Error | Each area that decides an answer is confirmed complete | B; a lever in DESIGN.md section 2.5 has `complete` false | An empty table cannot show that nothing exists. Until the area is confirmed, an answer it decides that would otherwise be No is Undetermined. Omission and partial answers are within the penalty notice. | S01 PENALTY NOTICE; S01 Provisions 8 [sf328.md §2, §8] |
| LEV-02 | Error | Every SF 328 item is determined | any of the ten items is Undetermined | The form requires Yes or No for each question; failure to answer all questions may be a basis for denial or revocation. | S01 Provisions 8; S01 PENALTY NOTICE [sf328.md §2, §8] |

## Question 1: foreign ownership

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| Q1-D1 | Note | A foreign owner at 5% or more makes Question 1 Yes | a foreign owner's highest of `pctEquity`, `pctVoting`, `pctClassMax`, `pctCommitment` is 5 or more | Q1 is Yes when a foreign person directly or indirectly owns, beneficially owns or subscribes to 5% or more of any class of stock, participation interest, units or total capital commitment. | S01 Q1 [sf328.md §3] |
| Q1-D2 | Note | Same-country or affiliated holdings that reach 5% together make Question 1 Yes | two or more foreign owners share an effective country (DESIGN.md 2.4) or an `affiliateGroup`, each under 5%, and their summed equity or voting is 5 or more | The Q1 instructions ask for each interest and the overall percentage where 5% or more is held in aggregate by foreign persons from the same country or within affiliated entities (I-1). | S01 Instructions Q1 item (5) [sf328.md §4] |
| Q1-D3 | Note | A foreign or foreign-controlled parent counts as a foreign owner | a parent is organized abroad or `foreignControlled`, and no owner row has the same normalized name | A parent owns at least a majority of voting securities; an entity controlled by a foreign person is a foreign person; Q1 counts indirect ownership. | S03 §117.3(b) "Parent"; S12 §800.224(b); S01 Q1 [reg_117_foci.md §6, §9] |
| Q1-01 | Warning | A fund's or trust's 5% investors or beneficiaries are identified | an owner of kind Fund or Trust has `investorsIdentified` = No | Where a 5% foreign owner or voting interest cannot be ascertained, DSS may find the company not eligible; a private fund may send its information directly to the CSA; the instructions ask for trust beneficiaries, trustees and settlors. | S05 Encl. 3 para 3.c(5); S01 Instructions Q1 NOTE and item (6) [reg_117_foci.md §2; sf328.md §4] |
| Q1-02 | Warning | A nominee or proxy holding names its beneficial owner | an owner has `nominee` true and `beneficialOwner` blank | Q1 covers beneficial ownership: the true owner with power to vote or direct the vote or disposition. | S01 Q1; S01 Definitions "Beneficial Owner", "Nominee Share", "Proxy" [sf328.md §5] |
| Q1-03 | Warning | A contingent right that would reach 5% is recorded with its resulting percentage | an owner has `contingent` filled and `pctOnExercise` blank, or `pctOnExercise` is 5 or more while the current holding is under 5; or a convertible debt has `conversionPct` 5 or more | Q1 includes subscription; the Q6 instructions ask the ownership percentage a convertible debenture would give. | S01 Q1; S01 Instructions Q6 [sf328.md §3, §4] |
| Q1-04 | Note | Foreign government ownership or control is a separate FOCI factor | an owner or parent has `govt` true | It is listed on its own among the factors DCSA considers. | S03 §117.11(b)(7) [reg_117_foci.md §2] |

## Question 2: foreign interests the organization owns

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| Q2-D1 | Note | Owning 10% or more of a foreign interest makes Question 2 Yes | an affiliate organized abroad has `pctOwned` 10 or more | Q2 asks whether the organization, directly or through subsidiaries or affiliates, owns 10% or more of any foreign interest. "Foreign interest" is the 117.3(b) term (an entity organized under foreign law), so a U.S.-organized affiliate does not count here even if foreign-controlled. | S01 Q2; S01 Definitions (Foreign Interest, per 117.3(b)); S03 §117.3(b) [sf328.md §3, §5; reg_117_foci.md §9] |
| Q2-01 | Warning | A 10% foreign interest is within Question 5's coverage | Q2-D1 fires and no arrangement names that interest | The Q5 coverage list includes subsidiaries and interests in which the organization owns 10% or more. | S01 Instructions Q5 [sf328.md §4] |

## Question 3: foreign persons in governance or management

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| Q3-D1 | Note | A foreign person on the governing body or in a management position makes Question 3 Yes | a person with any role other than observer only has a citizenship with no U.S. token | Management positions include directors, officers, executive personnel, partners, regents, trustees, SMOs, managers, governing board and committee members, the FSO and the ITPSO. | S01 Q3; S01 Instructions Q3 NOTE; S01 Definitions "Management Positions" [sf328.md §3, §4, §5] |
| Q3-01 | Note | A dual national who holds U.S. citizenship is not a foreign national | a citizenship names the U.S. and another country | "Foreign national" means a person who is not a citizen or national of the United States (I-8). | S03 §117.3(b) "Foreign national" [reg_117_foci.md §9] |
| Q3-02 | Note | A foreign observer is not counted as a governing-body member | a person whose only role is observer has a non-U.S. citizenship | The form, Part 117 and DoDM V2 do not mention observers; the definition of management positions does not list them. Answer SC-3. Depends on OD-4. | S01 Definitions "Management Positions"; lever_map.md §3 (searched, none); foci_sources.md G11, OQ-6 |

## Question 4: power to control

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| Q4-D1 | Note | A foreign right to elect, appoint or remove a director or a manager makes Question 4 Yes | a foreign right of kind "Elect or appoint directors", "Remove directors" or "Appoint or remove officers or managers" | Q4 covers power, direct or indirect, whether or not exercised, over the election, appointment or tenure of governing-body members or management positions. | S01 Q4; S03 §117.11(a)(1)(ii)(B) (see OQ-4) [sf328.md §3; reg_117_foci.md §1] |
| Q4-D2 | Note | A foreign veto or consent right, or other power over decisions, makes Question 4 Yes | a foreign right of kind "Veto or consent over decisions" or "Other power over decisions or activities" | Q4 covers the power to control or direct any decisions; the instructions ask which decisions a person may make unilaterally or with consent, and count power invoked by contract or other means. Depends on OD-5. | S01 Q4; S01 Instructions Q4 and NOTE; foci_sources.md OQ-6 [sf328.md §3, §4] |
| Q4-D3 | Note | Foreign binding authority makes Question 4 Yes | a foreign right of kind "Binding authority to act for the entity" | Q4 was updated to include binding authority as a means of foreign control. | S01 Q4; S07 SF 328 UPDATES b [sf328.md §3] |
| Q4-D4 | Note | A foreign voting majority, a foreign parent, or foreign rights to appoint a board majority make Question 4 Yes | one foreign owner or one `affiliateGroup` holds more than 50% of the vote; or Q1-D3 applies; or foreign elect/appoint rights cover more than half of `board.votingSeats` | A holder of a majority of voting securities is a parent and can control the election of the governing body (I-2). | S01 Q4; S03 §117.3(b) "Parent"; S05 Encl. 3 para 3.a [reg_117_foci.md §1, §6] |
| Q4-D5 | Note | A foreign lender's covenant to assume operational control makes Question 4 Yes | a debt has `controlCovenant` true | Power that may be invoked by contractual arrangement counts; the Q6 instructions ask for covenants allowing external parties to assume operational control. | S01 Instructions Q4 NOTE; S01 Instructions Q6 [sf328.md §4] |
| Q4-D6 | Note | A manager who takes direction from, or needs approval of, a foreign person makes Question 4 Yes | a person has `reportsToForeign` true | That foreign person has the power to control or direct decisions or activities (I-4). | S01 Q4; lever_map.md §2 "Reporting lines and dual roles" |
| Q4-01 | Warning | A director appointed by a foreign person has a matching right recorded | a person has `appointedByForeign` true and no foreign elect/appoint right is recorded | Q4 asks about power over appointment and tenure, whether or not exercised; an appointment made by a foreign person indicates the power may exist. | S01 Q4; S01 Instructions Q4 NOTE [sf328.md §3, §4] |
| Q4-02 | Warning | A waived or unused right still counts | S; a scenario sets `waived` true on a foreign right | Power counts whether or not exercised; only a right that has ended takes it out of Question 4 (I-7). | S01 Q4; S05 Encl. 3 para 3.a [sf328.md §3; reg_117_foci.md §1] |

## Question 5: contracts and arrangements

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| Q5-D1 | Note | Any contract, agreement, understanding, grant, side letter or arrangement with a foreign person makes Question 5 Yes | any arrangement row | The question names all of these; understandings and arrangements may be oral, express or implied. | S01 Q5; S01 Definitions "Agreement", "Arrangement", "Understanding" [sf328.md §3, §5] |
| Q5-D2 | Note | A foreign right held by contract, side letter, investor agreement, covenant or informal understanding makes Question 5 Yes | a foreign right with basis "Contract, side letter or investor rights", "Debt covenant" or "Informal or oral understanding" | The right rests on an agreement or understanding with a foreign person. | S01 Q5; S01 Definitions [sf328.md §3, §5] |
| Q5-D3 | Note | Foreign debt makes Question 5 Yes | any debt row | Q5 coverage names financial institutions; a loan or guarantee is an agreement with the creditor (I-3). | S01 Q5; S01 Instructions Q5 [sf328.md §4] |
| Q5-D4 | Note | A foreign revenue source makes Question 5 Yes | any revenue source row in the revenue used for Q7 | Revenue from a foreign person arises under a contract, agreement or arrangement; Q5 coverage names resellers, suppliers and service providers (I-3). | S01 Q5; S01 Instructions Q5 [sf328.md §4] |
| Q5-D5 | Note | Technology or IP sharing with a foreign joint-venture partner makes Question 5 Yes | an affiliate of relation Joint venture has `techShare` true | The Q2 NOTE says such an agreement, formalized or not, requires an affirmative Q5. | S01 Instructions Q2 NOTE [sf328.md §4] |

## Questions 6 to 9

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| Q6-D1 | Note | Any indebtedness, liability or obligation to a foreign person makes Question 6 Yes | any debt row | As borrower, surety, guarantor or other. | S01 Q6 [sf328.md §3] |
| Q6-D2 | Note | Debt to a U.S. lender owned or controlled by a foreign person counts | a debt with `lenderForeignControlledUS` true | The Q6 NOTE requires Yes in that case. | S01 Instructions Q6 NOTE [sf328.md §4] |
| Q7-D1 | Note | A single foreign source at 5% or more makes 7a Yes | a source in the revenue used for Q7 has `pct` 5 or more | Last fiscal year; total revenue, net income, tuition, gifts or endowments. | S01 Q7a [sf328.md §3] |
| Q7-D2 | Note | Foreign sources at 15% or more in aggregate make 7b Yes | the larger of `totalForeignPct` and the sum of sources is 15 or more | The aggregate threshold is 15% (lowered from 30%). | S01 Q7b; S07 SF 328 UPDATES b [sf328.md §3] |
| Q7-01 | Error | Overall foreign share for the last fiscal year entered (0 if none) | `revenue.fiscalYear` or `revenue.totalForeignPct` blank | The Q7 instructions ask for the overall percentage whatever the answer. | S01 Instructions Q7 [sf328.md §4] |
| Q7-02 | Warning | Projected revenue does not change Question 7 | S; the scenario changes revenue with `basis` Projected | Q7 asks about the last fiscal year. Projected figures are shown but Q7 uses actual figures for the last completed fiscal year (I-5). | S01 Q7 [sf328.md §3] |
| Q7-03 | Error | The overall share is not smaller than the listed sources | sum of sources exceeds `totalForeignPct` | A total smaller than its parts is a data error. | Tool data check |
| Q8-D1 | Note | A manager who holds a position with, consults for or represents a foreign person makes Question 8 Yes | a person in a management position has `foreignRole` filled | The question's own wording. | S01 Q8 [sf328.md §3] |
| Q9-D1 | Note | A recorded other factor makes Question 9 Yes | any other-factor row | Q9 covers information not given elsewhere indicating a foreign person could control or influence operations or management; 117.11(b)(8) is the matching factor. | S01 Q9; S03 §117.11(b)(8) [sf328.md §3; reg_117_foci.md §2] |

## Organization and structure

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| ORG-01 | Warning | Moving a foreign item within the organization does not change the SF 328 | S; an update changes only `heldAt` of a foreign item, or moves a person between family members | "Organization" means a business entity and its parents, subsidiaries, branch offices and divisions; an item moved among them stays in the answer (I-6). | S01 Definitions "Organization" [sf328.md §5] |
| ORG-02 | Note | Separating the classified component is one listed measure; no source says it replaces an ownership instrument | a segment has `separation` other than None | 117.11(d)(1)(vii) lists physical or organizational separation among non-ownership measures. | S03 §117.11(d)(1)(vii); S05 Encl. 3 para 3.d(2); foci_sources.md OQ-14 [reg_117_foci.md §3] |
| ORG-03 | Warning | Shared facilities or networks with a foreign parent or affiliate | a segment has `sharesFacilitiesWithForeign` or `sharesNetworksWithForeign` true | A U.S. entity generally cannot be collocated with the foreign parent or affiliate; an electronic communications plan addresses network separation. | S03 §117.11(h)(2), (h)(4) [reg_117_foci.md §4] |
| STR-01 | Warning | A parent holds a majority of the voting securities | a parent has `pctOfEntity` 50 or less | 117.3(b) defines a parent that way; a minority holder belongs under owners. | S03 §117.3(b) "Parent" [reg_117_foci.md §6] |
| STR-02 | Warning | An uncleared parent of a cleared entity: exclusion or processing | C; a parent with `clearance` Not cleared or Excluded | DoDM V1 has parents that do not need an FCL formally excluded by board action and completing an SF 328; DCSA decides whether the parent can be excluded or must be processed. | S15 para 4.10.b; S09 pp. 36-37 [reg_117_foci.md §6] |
| STR-03 | Warning | A parent that controls or manages the entity may have to be processed rather than excluded | a parent has `managesEntity` true and `clearance` Excluded | If the parent controls or manages the facility so that an exclusion resolution cannot be accepted, the parent must be processed for an FCL. | S09 p. 36 [reg_117_foci.md §6] |
| STR-04 | Note | A foreign ultimate parent does not provide the ultimate excluded parent package | a parent of level Ultimate is organized abroad | The Handbook asks it only of the ultimate U.S. parent ("NOT required for Ultimate Parents who are foreign"). | S09 p. 37; foci_sources.md OQ-16 [reg_117_foci.md §6] |
| STR-05 | Warning | A new parent: excluded-parent SF 328 and exclusion resolutions | C, S; the scenario adds a parent | A change of ownership creating a new excluded parent requires that parent's SF 328; exclusion resolutions are needed when ownership or KMP changes create new excluded parents or KMP. | S07 Implementation Guidance c; S09b page:21 [reg_117_foci.md §6] |

## Key management personnel and SMO

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| KMP-01 | Warning | The entity has and identifies exactly one SMO | zero or more than one person has role SMO | Entity eligibility requires the entity to have and identify the SMO, who holds ultimate authority over the facility's operations. | S03 §117.9(d)(1)(ii); S03 §117.3(b) "SMO" [reg_117_foci.md §5] |
| KMP-02 | Warning | SMO, FSO and ITPSO are U.S. citizens | a person with role SMO, FSO or ITPSO has a non-U.S. citizenship | Security officials are U.S. citizens except in exceptional circumstances; FSO and ITPSO are U.S. citizen employees. | S03 §117.7(b); S03 §117.9(d)(1)(iii)-(iv) [reg_117_foci.md §5] |
| KMP-03 | Note | A foreign officer, partner or director needs an exclusion action | Q3-D1 fires for a director or officer | DoDM V1: such a company may get an FCL if otherwise eligible and not under FOCI, with an exclusion action; the SMO will be a U.S. citizen. Exclusion language is prescribed in 117.7(c)(2) Table 1. | S15 para 4.9; S03 §117.7(c)(2) (cited instead of the defective cross-reference, OQ-5) [reg_117_foci.md §5] |
| KMP-04 | Warning | Under a FOCI action plan, positions requiring PCLs are held by eligible U.S. citizens residing in the U.S. | tier low is T1 or higher and a person with `requiresPCL` or role SMO, FSO or ITPSO is non-U.S. or has `residesUS` No | DoDM V2 states this for any FOCI action plan. | S05 Encl. 3 para 3.d(1) [reg_117_foci.md §5] |

## Substance check (DESIGN.md section 6)

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| SC-00 | Error | Every substance-check question answered for the current version of the scenario | S; any answer blank, a Yes or Unsure without a note, or `sc.confirmedRevision` differs from `scenario.revision` | The check guards against foreign control kept outside the recorded structure; answers given for an earlier version do not cover the current one. | Product safeguard; S05 Encl. 3 para 3.a; S03 §117.11(c)(1) [reg_117_foci.md §1, §2] |
| SC-01 | Error | A side letter or understanding is recorded as an arrangement | S; SC-1 is Yes and Question 5 is not Yes | Q5 names side letters, understandings and arrangements, written or oral. | S01 Q5; S01 Definitions "Arrangement", "Understanding" [sf328.md §3, §5] |
| SC-02 | Error | A veto or consent right is recorded as a control right | S; SC-2 is Yes and no foreign right of kind veto or consent exists | Q4 covers the power to control or direct any decisions, by contract or other means (OD-5). | S01 Q4; S01 Instructions Q4 NOTE [sf328.md §3, §4] |
| SC-03 | Error | An observer with influence is recorded and reflected in Question 4 or 9 | S; SC-3 is Yes and (no observer right is recorded, or neither Q4 nor Q9 is Yes) | "Influence" covers overt and covert efforts affecting decision-making; no source addresses observers (OD-4). | S01 Definitions "Influence"; S01 Q9; foci_sources.md G11, OQ-6 [sf328.md §5] |
| SC-04 | Error | A nominee or proxy arrangement names the foreign principal | S; SC-4 is Yes and no owner has `nominee` true with `beneficialOwner` filled, and no foreign elect/appoint or binding-authority right exists | Q1 covers beneficial ownership; a seat or office held for a foreign person is a power under Q4. | S01 Q1; S01 Definitions "Beneficial Owner", "Nominee Share", "Proxy"; S12 §800.224(b) [sf328.md §5] |
| SC-05 | Error | Funding dependence is recorded | S; SC-5 is Yes and none of Q5, Q6, Q7a, Q7b, Q9 is Yes | Q6 and Q7 cover foreign debt and revenue; 117.11 lists financial viability independent of foreign interests as a measure and requires a VT or PA entity to be financed to operate independently. | S01 Q6, Q7; S03 §117.11(d)(1)(iii), (d)(2)(iv)(C) [sf328.md §3; reg_117_foci.md §3, §4] |
| SC-06 | Error | A reporting line to a foreign person is recorded | S; SC-6 is Yes and no person has `reportsToForeign` true or `foreignRole` filled | Q4 covers the power to direct decisions; Q8 covers managers who hold positions with or represent foreign persons. | S01 Q4, Q8 [sf328.md §3] |
| SC-07 | Error | Control kept while its form changes is reflected in Question 4 or 9 | S; SC-7 is Yes and neither Q4 nor Q9 is Yes | FOCI is power, direct or indirect, whether or not exercised, by securities, contract or other means; an entity controlled by a foreign person is a foreign person. | S05 Encl. 3 para 3.a; S01 Instructions Q4 NOTE; S01 Definitions "Influence"; S12 §800.224(b) [reg_117_foci.md §1; lever_map.md §2] |
| SC-08 | Error | A contingent or springing right is recorded | S; SC-8 is Yes and no owner has `contingent` filled and no debt is convertible | Q1 includes subscription; the Q6 instructions ask about convertible debentures; Q4 counts power whether or not exercised. | S01 Q1; S01 Instructions Q4 NOTE, Q6 [sf328.md §3, §4] |
| SC-09 | Error | No substance-check answer left Unsure | S; any answer is Unsure | The SF 328 is certified under 18 U.S.C. 1001; partial answers are within the penalty notice. Unsure also blocks Negated (DESIGN.md section 5). | S01 PENALTY NOTICE [sf328.md §8] |

## Instrument tier indication (DESIGN.md section 7)

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| TIER-01 | Note | No instrument indicated | every item No | No FOCI indicator remains on the form. DCSA may still consider other information. | S03 §117.11(c)(1) [reg_117_foci.md §2] |
| TIER-02 | Note | Positive measures indicated (T1) | tier low T1 | Non-ownership factors such as debt, contracts and income are addressed by measures listed in 117.11(d)(1). | S03 §117.11(d)(1)(i)-(x); S05 Encl. 3 para 3.d(2) [reg_117_foci.md §3] |
| TIER-03 | Note | Board resolution indicated (T2) | tier low T2 | Applies when a foreign interest cannot elect, or is not entitled to, representation on the governing board. | S03 §117.11(d)(2)(i) [reg_117_foci.md §4] |
| TIER-04 | Note | Security control agreement indicated (T3) | tier low T3 | Applies when the foreign interest does not effectively own or control the entity but is entitled to board representation. | S03 §117.11(d)(2)(ii); S05 Encl. 3 para 3.f(3) [reg_117_foci.md §4] |
| TIER-05 | Note | Special security agreement, voting trust or proxy agreement indicated (T4) | tier low T4 | Applies when a foreign interest effectively owns or controls the entity; the tool does not choose among them. | S03 §117.11(d)(2)(iii)-(iv); S05 Encl. 3 para 3.d(3) [reg_117_foci.md §4] |
| TIER-06 | Note | The facts do not settle effective control; the indication is a range | tier high above tier low | No source defines "effectively owns or controls"; DSS may reject or modify any plan; the Government may impose any measure. | S05 Encl. 3 para 3.d(3); S03 §117.11(a)(7); foci_sources.md OQ-3 [reg_117_foci.md §1] |
| TIER-07 | Note | Proscribed information: NID under an SSA; no restriction under a VT or PA | tier high T4 and `entity.proscribedAccess` true | Access to proscribed information under an SSA needs a National Interest Determination; VT and PA impose no restriction on eligibility. | S03 §117.11(d)(2)(iii)(B), (d)(2)(iv); S05 Encl. 3 para 3.d(3)(d) [reg_117_foci.md §4] |
| TIER-08 | Warning | Foreign government ownership or control | an owner, parent or right holder has `govt` true | A separate factor; limited eligibility is not available for proscribed information when a foreign government owns or controls the entity; proscribed contracts need a waiver unless cleared under a PA or VT. | S03 §117.11(b)(7), (e)(4); S05 Encl. 3 para 3.k(1)-(2) [reg_117_foci.md §2, §3] |
| TIER-09 | Note | Supporting obligations of SCA, SSA, VT and PA | tier high T3 or above | Government security committee; technology control, electronic communications, affiliated operations and facilities location plans; qualifications of trustees, proxy holders and outside directors; annual meetings and reports. | S03 §117.11(f), (g), (h), (i) [reg_117_foci.md §4] |
| TIER-10 | Note | Under a VT or PA, foreign-owner approval is limited to five matters | tier high T4 and a foreign veto or consent right exists | Sale or disposal of assets, pledges and encumbrances, mergers and reorganizations, dissolution, bankruptcy filing. | S03 §117.11(d)(2)(iv)(A)(1)-(5) [lever_map.md L2] |
| TIER-11 | Note | No cost figure is shown | every result page | No citable source for any cost was found; the cost slot stays empty until a cited source is added. | lever_map.md §4; foci_sources.md G6 |

## Reporting (cleared) and eligibility (uncleared) (DESIGN.md section 8)

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| REP-01 | Warning | Change of ownership or control | C, S; the scenario changes owners, parents or foreign rights | A changed condition: change of ownership or control, including stock transfers that affect control. | S03 §117.8(c)(7)(i) [reg_117_foci.md §7] |
| REP-02 | Warning | Change of operating name or address | C, S; the scenario sets `entity.operatingName` or `entity.address` | A changed condition. | S03 §117.8(c)(7)(ii) [reg_117_foci.md §7] |
| REP-03 | Warning | Change to KMP information | C, S; the scenario adds, removes or changes a person with role SMO, FSO, ITPSO or other KMP | Any change to information previously submitted for KMP is a changed condition; a full new KMP list is needed only at the contractor's discretion or on CSA request. | S03 §117.8(c)(7)(iii) [reg_117_foci.md §5, §7] |
| REP-04 | Warning | An SF 328 answer changes | C, S; any item differs from the baseline | A material change in FOCI information is reported by an updated SF 328 in accordance with CSA-provided guidance; unchanged answers need not be repeated; the explanation must say how FOCI changed. "Material" has no current definition (OD-2). | S03 §117.8(c)(7)(v); S01 Instructions "Material Change"; S08 "Updated SF-328" [reg_117_foci.md §7; sf328.md §4] |
| REP-05 | Note | FOCI facts change without an answer changing | C, S; a foreign row changes and no item changes | Whether this is material is for CSA guidance; DoDM V2 says DSS will publish a definition; no current one was found. | S05 Encl. 3 para 3.l(2); foci_sources.md G4 [reg_117_foci.md §7] |
| REP-06 | Warning | Discussions that may reasonably lead to effective foreign ownership or control | C, S (any status); scenario tier low is T4 and baseline tier low is below T4, or the scenario adds a foreign or foreign-controlled parent | Such discussions, consultations or agreements must be reported in writing; negotiations for a merger, acquisition or takeover by a foreign interest require notice of their commencement, with a plan to negate or mitigate and copies of the agreements. | S03 §117.8(c)(7)(v); S03 §117.11(c)(2)(i)-(ii) [reg_117_foci.md §7] |
| REP-07 | Warning | Closing before mitigation | as REP-06 | DSS invalidates the FCL until an acceptable FOCI action plan and interim measures exist; an invalidated contractor cannot receive new classified material or bid on new classified contracts. | S05 Encl. 3 para 3.b(4), 3.n(8) [reg_117_foci.md §7] |
| REP-08 | Note | No deadline in days is stated | C, S; any of REP-01 to REP-07 fires | Part 117 states no number of days for these reports; DoDM V2 says timely, by designated means; follow CSA-provided guidance. | S03 §117.8(c)(7); S05 Encl. 3 para 3.l(1); foci_sources.md G5, OQ-1 [reg_117_foci.md §7] |
| REP-09 | Note | A subcontractor notifies its prime | C, S; `entity.isSubcontractor` and any of REP-01 to REP-04 | Subcontractors notify primes of reports made under 117.8(c)(7) to (c)(10). | S03 §117.8(c)(14) [reg_117_foci.md §7] |
| REP-10 | Note | A mitigated entity reports changes under its instrument | C, S; `entity.existingMitigation` is not None and the scenario changes KMP, parents, affiliates, segments or ownership | Under VT, PA, SSA or SCA the annual implementation and compliance report covers changes or impending changes in KMP, organizational structure or ownership; a board resolution carries annual certification; changed conditions may justify adjusting the measure. | S03 §117.11(i)(2), (d)(2)(i)(B), (a)(6) [reg_117_foci.md §4, §7] |
| REP-11 | Note | The highest cleared entity reports for the chain | C, S; `highestCleared` false and any of REP-01 to REP-04 | The highest cleared U.S. entity is responsible for timely reporting of changed conditions impacting the corporate chain. | S09 p. 46 [sf328.md §9] |
| REP-12 | Note | CFIUS review is separate | C, S; REP-06 fires | CFIUS and the CSA FOCI review run in parallel as separate processes; failure to meet FOCI reporting may lead the CSA to recommend a full CFIUS investigation. | S03 §117.11(j)(2)-(3) [reg_117_foci.md §8] |
| REP-13 | Note | Schedule 13D: the sources conflict | C, S; `publiclyTraded` Yes and REP-01 fires | 117.8(c)(7)(v) says to forward a Schedule 13D received from the investor; the October 2026 newsletter says Schedules 13D and 13G are no longer required for Q1. | S03 §117.8(c)(7)(v); S08; foci_sources.md OQ-7 |
| ELIG-01 | Note | An in-process entity under FOCI is ineligible until measures are in place | U, S; `inProcess` true and any item Yes | Ineligible unless and until effective measures negate or mitigate FOCI to the CSA's satisfaction; eligibility requires not being under FOCI to a degree inconsistent with the national interest. | S03 §117.11(a)(3); S03 §117.9(c)(6) [reg_117_foci.md §1] |
| ELIG-02 | Note | How an in-process entity updates a submitted SF 328 is not stated | U, S; `inProcess` true and any item changes | 117.8(c)(7) duties are written for contractors; the sources found do not cover an in-process update (DQ-1). | S03 §117.8(c)(7); DESIGN.md DQ-1 |

## Adoption and export (DESIGN.md sections 2.7 and 10)

| ID | Severity | Rule | Fires when | Why | Reference |
|---|---|---|---|---|---|
| ADP-01 | Error | Adoption date entered | A; `adoption.date` blank (validity and future dates are DATA-02) | The export must describe a structure that exists from a known date. | Product safeguard; S01 CERTIFICATION [sf328.md §8] |
| ADP-02 | Error | Attestation confirmed with name and title | A; `attest.confirmed` false, or `byName` or `byTitle` blank | The person adopting attests the changes have taken effect and the record is the structure actually adopted; the SF 328 is certified true, complete and correct, under 18 U.S.C. 1001. | Product safeguard; S01 CERTIFICATION, PENALTY NOTICE [sf328.md §8] |
| ADP-03 | Error | Every change still applies to the baseline | S, A; an update or remove refers to a baseline row that no longer exists, or an add duplicates an existing row id | A change that cannot be applied leaves the scenario state unknown. | Tool data check |
| ADP-04 | Warning | The baseline changed after adoption | A; current baseline hash differs from `adoption.baselineHash` | The adopted snapshot and its export are unchanged; the record now differs from what was adopted. | Tool data check |
| ADP-05 | Note | Handle exports and backups as sensitive | A; on the export dialog | A filled-in SF 328 is CUI (PROPIN, FEDCON); the export carries its answers. The tool does not encrypt files. | S01 header [sf328.md §8]; foci_sources.md OQ-13 |
