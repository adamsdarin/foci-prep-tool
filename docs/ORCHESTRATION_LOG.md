# Orchestration log

This log records each delegated task: its date, what was done, which agent and model did it, the outcome, and any escalation with its reason.

| Date | Task | Agent | Model | Outcome | Escalation |
|---|---|---|---|---|---|
| 2026-12-12 | Gate 0: decisions confirmed (repo, users, levers, cost tiers, folder) | orchestrator | opus | Owner confirmed all five | none |
| 2026-12-12 | Define the six agents in .claude/agents/ | orchestrator | opus | Done | none |
| 2026-12-12 | Clone sf328-interactive-source to ../sf328-ref (v1.0.0, 019e17d) | orchestrator | opus | Done | none |
| 2026-12-12 | Scaffold the repo and make the first commit | mechanic | haiku | Done: scaffold committed on main; ~92k tokens | none |
| 2026-12-12 | Build docs/research/foci_sources.md | regulatory-researcher | sonnet | Done: 4 files (foci_sources.md, sf328.md, reg_117_foci.md, lever_map.md), 17 open questions; dcsa.mil returned 403; no citable cost figures; ~283k tokens | none |
| 2026-12-12 | Write docs/DESIGN.md and docs/design/rules.md | architect | opus | Done: 98 rules (24 errors, 25 warnings, 49 notes), 12 owner decisions OD-1 to OD-12; ~292k tokens | none |
| 2026-12-12 | Commit research and design on design/gate-1; update log and handoff | mechanic | haiku | Done: one local commit on design/gate-1; nothing pushed | none |
| 2026-12-12 | Gate 1: owner approved DESIGN.md with all twelve recommendations | orchestrator | opus | approved | none |
| 2026-12-12 | Record Gate 1 approval, open branch build/v1 | mechanic | haiku | done | none |
| 2026-12-12 | S1 skeleton: app, CSP, disclaimer, dashboard, storage, build_release.py | implementer | sonnet | done, about 103k tokens | none |
| 2026-12-12 | S1 tests: harness, T1, T12 round trip (35 pass) | test-writer | sonnet | done | none |
| 2026-12-12 | S1 verify and commit | mechanic | haiku | done | none |
| 2026-12-12 | S2 rule framework, entity profile, ENT and DATA rules, statements, catalog generator | implementer | sonnet | done, about 100k tokens | none |
| 2026-12-12 | S2 fix: ENT-04 scope narrowed to subsidiaries and segments; catalog plural | implementer | sonnet | done (same agent, resumed) | none |
| 2026-12-12 | S2 tests: T2 with rules.md sync, T3 for ENT and DATA, reviewed warnings, T8 About (146 pass) | test-writer | sonnet | done | none |
| 2026-12-12 | S2 verify and commit | mechanic | haiku | done | none |
| 2026-12-12 | S3 lever tables L1 and L5, completeness confirmations, Q1, Q2, Q4-D4 derivations, Undetermined logic, baseline evaluation page, Q1/Q2/STR rules | implementer | sonnet | done, about 155k tokens | none |
| 2026-12-12 | S3 tests: T3 and T4 for Q1/Q2/STR/Q4-D4, Undetermined logic, lever UI, T8 evaluation view; S2 clean-fixture assertion corrected to the design's "no Error findings" (354 pass) | test-writer | sonnet | done | none |
| 2026-12-12 | S3 verify and commit | mechanic | haiku | done | none |
| 2026-12-12 | S4 lever tables L2, L3, L4; Q3, Q4, Q8 derivations; KMP rules | implementer | sonnet | done, about 154k tokens | none |
| 2026-12-12 | S4 fix: person with no role is a blank input (Q3/Q8 Undetermined); Q8 foreignAddress field added per SF 328 Q8 instructions and OD-6 | implementer | sonnet | done (same agent, resumed) | none |
| 2026-12-12 | S4 tests: T3 for Q3/Q4/Q8/KMP, OD-4 and OD-5 cases, no-role semantics, people and rights UI; stale S3 tests updated (543 pass). Found: addLeverRow throws on prototype keys (fix scheduled in S5) | test-writer | sonnet | done | none |
| 2026-12-12 | S4 verify and commit | mechanic | haiku | done | none |
| 2026-12-12 | S5 lever tables L6-L9 and Other factors; Q5, Q6, Q7, Q9 derivations; ORG rules; LEV rules (added to this slice: unassigned in DESIGN.md 15); own-property guard on prototype keys | implementer | sonnet | done, about 182k tokens | none |
| 2026-12-12 | S5 fix: Q7-02 narrowed to its rules.md trigger; missing basis and same-year conflicting actuals make Q7 Undetermined; lenderForeignControlledUS counts as foreign-controlled | implementer | sonnet | done (same agent, resumed) | none |
| 2026-12-12 | S5 tests: T3 for Q5/Q6/Q7/Q9/ORG/LEV, Q7 boundaries, interpretations, prototype keys, L6-L9 UI; complete clean fixture (755 pass). Found: setComplete throws without an audit array (fix in S6) | test-writer | sonnet | done | none |
| 2026-12-12 | S5 verify and commit | mechanic | haiku | done | none |
| 2026-12-12 | S6 scenario engine (apply, diff, evaluate), scenario editor, ADP-03, Q4-02/Q7-02/ORG-01 wired to real scenarios, setComplete audit fix | implementer | sonnet | done, about 199k tokens | none |
| 2026-12-13 | S6 tests: T5 engine, scenario integration and lifecycle UI, T10 basics (838 pass). Run interrupted by a session restart and resumed. Note: it deleted its own temp copy through Python after a delete-confirmation hook; packets now say stop on any hook | test-writer | sonnet | done | none |
| 2026-12-13 | S6 verify and commit | mechanic | haiku | done | none |
| 2026-12-13 | S7 substance check: SC-1 to SC-9 questions, SC-00 to SC-09 rules, staleness key, blocking function for Negated and adoption, scenario-page UI | implementer | sonnet | done, about 117k tokens; stopped correctly when a hook blocked a cleanup delete | none |
| 2026-12-13 | S7 tests: T3 for SC rules, T6 blocking and staleness, reflected status, UI, T10 phrase lint (988 pass) | test-writer | sonnet | done | none |
| 2026-12-13 | S7 verify and commit | mechanic | haiku | done | none |
| 2026-12-13 | S8 outcome classes (OD-1 b), tier indication (OD-3 a), cost slot, 117.11(b) factors, result, compare and print views, TIER rules | implementer | sonnet | done, about 200k tokens | none |
| 2026-12-13 | S8 fix: tier and 117.11(b) factors on the baseline evaluation page per DESIGN.md 12.3 (an older test had forbidden it) | implementer | sonnet | done (same agent, resumed) | none |
| 2026-12-13 | S8 tests: T6 outcome, T7 tier, T8 on result/compare/print, compare order, T10 widened to every control in the document (1188 pass). Found: plural "entrys"; baseline cost list not rendered (fix in S9) | test-writer | sonnet | done, about 280k tokens | none |
| 2026-12-13 | S8 verify and commit | mechanic | haiku | done | none |
| 2026-12-13 | S9 reporting panel, REP and ELIG rules (OD-2 a, OD-6 a, OD-12 a), S8 fixes (plural, baseline cost rendering) | implementer | sonnet | done, about 140k tokens | none |
| 2026-12-13 | S9 fixes: OD-12 agency glossary line added (it was missing); print open-findings count aligned with the screen | implementer | sonnet | done (same agent, resumed twice) | none |
| 2026-12-13 | S9 tests: T9 reporting, OD-2/OD-12 cases, REP/ELIG coverage (1366 pass). A hook blocked its scratch cleanup (rm -rf); it stopped correctly and redid the sanity run in a new folder without deleting | test-writer | sonnet | done | none |
| 2026-12-13 | S9 verify and commit | mechanic | haiku | done | none |
| 2026-12-13 | S10 adoption dialog, frozen snapshot, read-only lock and reopen, export envelope and SF 328 mapping, ADP rules | implementer | sonnet | done, about 309k tokens | none |
| 2026-12-13 | S10 tests: T11 refusals, snapshot, envelope hash, vocabularies, cross-tool run of the SF 328 tool's own validate on the export (none of the required rules fired) (1558 pass) | test-writer | sonnet | done, about 282k tokens | none |
| 2026-12-13 | S10 verify and commit; DESIGN.md 2.3 and 10.3 record the foreignAddress field added in S4 | mechanic | haiku | done | none |
| 2026-12-13 | S11 backup and restore (hash, count, 20 MB limit, prototype keys), escaping sweep (no raw interpolation found), next baseline from an adopted scenario, Q5 explanation in the export for the Q5-D5-only case | implementer | sonnet | done, about 148k tokens | none |
| 2026-12-13 | S11 tests: T12 completed, T13 sweep across about 60 views, next baseline, Q5-D5 export with cross-tool check (1603 pass; 10 product mutants all caught) | test-writer | sonnet | done | none |
| 2026-12-13 | S11 verify and commit; DESIGN.md 2.8 and 10.3 record the S11 choices (confirmations reset on next baseline; explain['5'] for the Q5-D5-only case) | mechanic | haiku | done | none |
| 2026-12-13 | S12 tooling: browser smoke (Chrome, CSP blocks fetch), demo build with --check, check_scripts, CI workflow (written, not pushed), RUN_TESTS, CHANGELOG, SECURITY.md | implementer | sonnet | done, about 118k tokens | none |
| 2026-12-13 | S12 documents: user manual and security fact sheet; fix: About shows the research basis (DESIGN.md 12.12) | implementer | sonnet | done | none |
| 2026-12-13 | S12 tests: T14 no-network walk-through, About, DOCS verbatim-quote checks (1643 pass) | test-writer | sonnet | done | none |
| 2026-12-13 | Independent full-build review: 1 Blocker (script injection via crafted backup), 7 Major, 6 Minor, 9 Notes; docs/reviews/BUILD_REVIEW_2026-12-13.md | reviewer | opus | done, about 161k tokens | none |
| 2026-12-13 | Owner decisions OD-13 (foreign-appointed director makes Q4 Yes), OD-14 (record wins over a substance-check No), OD-15 (exercisable right reaching 5% makes Q1 Yes, I-10) | owner | - | decided | none |
| 2026-12-13 | Design amendments for the review: DESIGN.md and rules.md, 104 rules | architect | opus | done, about 285k tokens | none |
| 2026-12-13 | Review fixes batch 1: escaping sweep, snapshot schema validation, hash-based CSP, M-5, M-7, m-1, m-2, m-4, N-2, N-3, N-5, N-6 | implementer | sonnet | done, about 256k tokens | none |
| 2026-12-13 | Review fixes batch 2: rule amendments built (Q4-D7, SC-10, Q1-D4, Q1-05, Q4-03, DATA-02/03/06 and others); baseline as-of input | implementer | sonnet | done, about 360k tokens | none |
| 2026-12-13 | Tests for the review fixes: fixtures repaired, new rule and hostile-snapshot tests (1885 pass) | test-writer | sonnet | done, about 164k tokens | none |
| 2026-12-13 | Re-check of the build review: 20 findings closed; M-2 residual, m-6, N-3 open; new R-1 to R-10 | reviewer | opus | done, about 125k tokens | none |
| 2026-12-13 | Owner decisions OD-16 (any foreign-appointed management position makes Q4 Yes), OD-17 (recorded observer ties contradict an SC-3 No), OD-18 (an unreadable snapshot is kept untouched), DQ-9 (confirmed; ties only) | owner | - | decided | none |
| 2026-12-13 | Re-check design amendments: 106 rules, DATA-07, ADP-06, section 15.2; replace-import rule added by the orchestrator | architect | opus | done, about 297k tokens | none |
| 2026-12-13 | Re-check fixes batch 3 and replace-import guard; CI actions pinned by commit SHA; Cancel default on destructive confirms; R-9(b) | implementer | sonnet | done, about 440k tokens | none |
| 2026-12-13 | Tests for the re-check fixes (2109 pass) | test-writer | sonnet | done, about 160k tokens | none |
| 2026-12-13 | Final check of the re-check fixes: no Blocker, Major or Minor open; 2 new Notes (F-1 "NA" read as blank, accepted; F-2 wording, fixed); verdict ready for Gate 2 | reviewer | opus | done, about 233k tokens | none |
| 2026-12-13 | OD-7: owner chose to read the DCSA FOCI pages in the desktop app's built-in browser; the orchestrator captured 14 pages | owner / orchestrator | - | done | none |
| 2026-12-13 | OD-7 re-check of 106 rules against the DCSA pages (S20): A 0, B 7, C 21, D 78; no rule change needed; docs/research/od7_recheck_2026-12-13.md | regulatory-researcher | sonnet | done, about 133k tokens | none |
| 2026-12-13 | Gate 2 approved by the owner: full release (public MIT repository, merge build/v1 into main, push, tag v0.1.0, GitHub release with the tool and the demo), conditional on the OD-7 re-check changing no rule (it changed none) | owner | - | approved | none |
| 2026-12-13 | Pre-release: OD-7 wording in the app, manual, DESIGN.md and HANDOFF; local paths removed from tracked files; CHANGELOG 0.1.0 dated | implementer | sonnet | done, about 54k tokens | none |
