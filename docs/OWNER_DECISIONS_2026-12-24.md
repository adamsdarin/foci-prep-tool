# Open decisions for the owner

Prepared 2026-12-24. Nothing here is built, and none of it holds up v0.1.1. Mark a choice in the last column; "OK" accepts the recommendation.

**If you only answer three, answer 1, 2 and 3.** They are the ones that can change a result. The rest add or reword notes.

"DCSA's pages" means the FOCI web pages read on 2026-12-13. They are undated guidance that still cites the 2006 NISPOM, so anything taken from them would be worded "DCSA's web page states…" and Part 117 would govern.

## Changes that can alter a result

| # | Question | Recommendation | What changes in the tool | Your answer |
|---|---|---|---|---|
| 1 | **DQ-5.** A foreign lender can convert its loan into 5% or more of the company. Should that make Question 1 Yes? Today the same right makes it Yes when entered as an owner's option, but only raises a warning (Q1-03) when entered on a loan. | **Yes.** The same right should give the same answer wherever it is entered. The form does not define "subscribe to", so this extends the reading you approved in OD-15. | Question 1 becomes Yes for such a loan, and Undetermined when the percentage is blank. Warning Q1-03 is no longer needed in its present form. The export explains the Yes. | |
| 2 | **DQ-7.** A foreign person holds a right that would give it more than half the vote if used. Should that count as control now, for Question 4 and the mitigation tier? | **Yes for Question 4; for the tier, show a range, not a firm result.** Question 4 asks about power "whether or not exercised". Nothing found says how DCSA ranks an unused right. | Question 4 becomes Yes. The tier shows a range that reaches the majority-control level. The tool would need a "% of vote on exercise" entry, because today's field does not separate votes from shares. | |
| 3 | **DQ-6, the remaining part.** When someone answers No to a substance-check question but the record shows otherwise, the record wins. Do you confirm which facts count as "shows otherwise"? | **Confirm as built.** SC-1: a side letter, understanding, arrangement, or oral or implied agreement. SC-2: a veto. SC-4: a nominee holding. SC-6: someone who reports to a foreign person. SC-8: a conversion or exercise right. SC-5 (financial dependence) and SC-7 (control kept in a new form) stay untested because they are judgments. | Nothing. The alternative, counting any contract or foreign revenue, would force Yes answers that may be untrue. | |

## Notes and wording

| # | Question | Recommendation | What changes in the tool | Your answer |
|---|---|---|---|---|
| 4 | **B-1, OQ-19.** DCSA's page says a technology control plan is required where there are foreign board members. Part 117 names only companies under a trust, proxy, SSA or SCA, "and when otherwise deemed appropriate". Show the page's statement for a foreign-citizen director whom no foreign owner appointed? | **Yes, as a note.** It is a fact the user would want before a DCSA review, and today that case shows nothing about the plan. | One new note, quoting DCSA's page beside Part 117. No tier change. | |
| 5 | **B-2.** DCSA's pages also list a visitation plan and quarterly board and security committee meetings. Add them to the list of supporting obligations (TIER-09)? | **Yes.** The current list is correct but shorter than what DCSA's pages describe. | One sentence and two citations added to TIER-09. | |
| 6 | **B-3, OQ-20.** DCSA's page says proxy, voting trust and SSA agreements expire after five years. Show it? | **Yes, as DCSA's statement.** It is the life of an agreement, not a reporting deadline, so it does not break the no-deadline rule. Part 117 gives no duration. | One sentence added to TIER-09, and the "No duration shown" entry in the design is updated. | |
| 7 | **B-4.** DCSA's pages mention 45 days for sending certain plans after an agreement. Show it? | **No.** The pages disagree on whether it is "must" or "should", and it would break your no-deadline rule. | Nothing. | |
| 8 | **B-5, OQ-18.** DCSA's FAQ says non-U.S. citizens cannot be key management personnel. The DoD manual and Part 117 let a company exclude a foreign officer or director instead. Change KMP-03? | **Keep the rule and cite the FAQ beside it.** The FAQ is about people being cleared and does not mention exclusion. | One citation and a short clause in KMP-03. | |
| 9 | **B-6, OQ-21.** ELIG-02 says the sources do not cover how a company still being cleared updates a submitted SF 328. DCSA's FAQ says to submit one "when significant changes occur", but not how. Reword it? | **Yes.** The current sentence is no longer fully accurate. | ELIG-02 reworded: DCSA's FAQ says an SF 328 is submitted when significant changes occur; it gives no procedure for a company in process. | |
| 10 | **B-7.** DCSA's page asks public companies for Schedules 13D and 13G in the clearance package. A newsletter says the form no longer needs them. Resolve the conflict note (REP-13)? | **Keep the note and add this as a third source.** The page is about the clearance package, not Question 1, so it does not settle the conflict. | One citation and clause in REP-13. | |
| 11 | **B-8, OQ-22.** DCSA's page says excluded parents need not be processed under an SSA, proxy or voting trust, but must be under a board resolution, an SCA or no FOCI. Show it? | **Citation and one sentence only.** The tool gives the tier as an indication, so it should not decide a parent's treatment from it. | One sentence added to STR-02. No link to the tier result. | |
| 12 | **B-9.** For a company still being cleared, DCSA's page says the highest uncleared U.S. parent files one consolidated SF 328 for the tiers above. The tool says this only for cleared companies. Add it? | **Yes.** Who files is a basic question for a first-time company. | One new note for companies in process, and two citations on ENT-04. | |
| 13 | **OQ-23.** The About page says DCSA's pages are guidance that cites the 2006 NISPOM and that Part 117 governs. Keep that caveat? | **Keep it.** It is accurate, and items 4 to 12 rely on it. | Nothing. | |

## Later, with the importer

| # | Question | Recommendation | What changes in the tool | Your answer |
|---|---|---|---|---|
| 14 | **DQ-8.** SF328 Interactive adds up indirect owners in its 100% check, so a normal parent-and-grandparent chain exported from this tool would look like 200%. Which tool should change? | **SF328 Interactive, as part of the importer (Gate 3).** The figures this tool exports are right, and changing them would hide a real owner. | Nothing here. In SF328 Interactive, the 100% check counts direct owners only. | |

## If you accept these

Items 1 and 2 change results, so together they would be v0.2.0, with an independent review before release. Items 4 to 6 and 8 to 12 are wording and notes that can go in the same version. Items 3, 7 and 13 only need recording. Item 14 waits for your separate Gate 3 approval.

Sources: `docs/research/od7_recheck_2026-12-13.md` (B items, OQ-18 to OQ-23) and `docs/DESIGN.md` section 17.4 (DQ items).
