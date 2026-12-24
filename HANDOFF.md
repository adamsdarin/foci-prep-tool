# HANDOFF — FOCI Prep Tool

Last updated: 2026-12-24 by Claude (v0.1.1 released, demo live on GitHub Pages)

## Current State

v0.1.1 is RELEASED (2026-12-24, owner's yes): PR #2 merged as `32cc4f1`, signed tag `v0.1.1`, release workflow run 51675441832. It is a packaging release: the application differs from v0.1.0 only in the version it shows and the script hash in its CSP. Checked on the published files: every line of `SHA256SUMS.txt`, both provenance attestations (they name `v0.1.1` and `32cc4f1`), and <https://adamsdarin.github.io/foci-prep-tool/> is the demo byte for byte. GitHub Pages deploys from GitHub Actions, with `main` and tags `v*` allowed. The website's `npm run check-demos` passes for this tool; `/foci-prep/` is not published yet (local branch `feature/foci-prep-publish` of `fsotools-website`).

The state before it, v0.1.0:

Status: RELEASED. Gate 2 approved by the owner on 2026-12-13; `adamsdarin/foci-prep-tool` is public, `build/v1` is on `main`, tag `v0.1.0`, and the GitHub release "FOCI Prep Tool v0.1.0" (2026-12-13 23:58 UTC) carries `FOCI_Prep_Tool_v0.1.0.HTM` and `FOCI_Prep_Tool_v0.1.0_DEMO.HTM`. On 2026-12-14 PR #1 (`claude/license-mit-only`) merged as `402b10d`: LICENSE is the plain MIT text, so GitHub detects it as MIT; `verify` passed. OD-7 closed: DCSA pages read 2026-12-13, no rule change needed.

Repository at `the repository root`. Status before the release: all twelve build slices (S1 to S12, DESIGN.md section 15), the build-review fixes and the re-check fixes are committed on local branch `build/v1`. Gate 1 passed on 2026-12-12: the owner approved `docs/DESIGN.md` with all twelve recommendations (OD-1 to OD-12, section 16). On 2026-12-13 the owner decided OD-13 to OD-15 for the build review, and OD-16 to OD-18 and DQ-9 for the re-check.

Verification after the final check: full suite `npm test` 2109 pass, 0 fail; live browser smoke (`01_TOOL/browser_smoke.js`) passes on the release build and the demo build; `check_scripts.py`, `build_release.py --check`, `make_demo.py --check` and `make_rule_catalog.py --check` pass. The design has 106 rules. The CI workflow (`.github/workflows/verify.yml`) has its GitHub Actions pinned by full commit SHA; it is committed but not pushed.

Build review: `docs/reviews/BUILD_REVIEW_2026-12-13.md` (1 Blocker, 7 Major, 6 Minor, 9 Notes). Re-check: `docs/reviews/BUILD_REVIEW_2026-12-13_RECHECK.md`. Final check: `docs/reviews/BUILD_REVIEW_2026-12-13_FINAL.md` found no open Blocker, Major or Minor. M-2 residual, m-6, N-3 and R-1 to R-10 are closed (R-7 accepted unchanged); F-1 accepted, F-2 fixed. Status: ready for Gate 2.

Research and design are committed on `design/gate-1` (off `main`); the Gate 1 approval record is committed there too, and `build/v1` is cut from it:
- `docs/research/` holds four files (foci_sources, sf328, reg_117_foci, lever_map) with 17 open research questions. dcsa.mil pages read 2026-12-13 and the rules re-checked (`docs/research/od7_recheck_2026-12-13.md`); no rule changes needed; B items await the owner. No citable cost figures were found, so none are in the design.
- `docs/DESIGN.md` and `docs/design/rules.md` hold the design (106 rules) and the owner decisions OD-1 to OD-18.

The build review's fixes are re-checked, the reviewer's final check is done, and v0.1.0 is published (see Status).

Gate 0 decisions (confirmed 2026-12-12): new public MIT repo `adamsdarin/foci-prep-tool`, separate from `sf328-interactive-source`; users are uncleared and cleared entities; the tool works through nine mitigation levers; cost tiers only where a cited source supports them; build in this folder with the SF 328 reference clone at `../sf328-ref` (read-only). Six agents are in `.claude/agents/`; orchestration rules are in `CLAUDE.md`; delegated tasks are in `docs/ORCHESTRATION_LOG.md`.

## Next

1. The website: merge `feature/foci-prep-publish` in `fsotools-website` once the owner says so. Merging it publishes `/foci-prep/`.
2. The owner answers `docs/OWNER_DECISIONS_2026-12-24.md` (14 items). None holds up v0.1.1.

## Open Questions

- All of the open items below are on one sheet with a recommendation each: `docs/OWNER_DECISIONS_2026-12-24.md`.
- Open for a later release: the B items and OQ-18 to OQ-23 in `docs/research/od7_recheck_2026-12-13.md`.
- Owner questions DQ-5, DQ-7, DQ-8, and the rest of DQ-6, in `docs/DESIGN.md` section 17.4.
- Gate 3: the SF 328 importer. Not started; owner approval required first. Note for that work: the SF 328 tool's own 100% check counts indirect parent rows, so an exported two-tier chain trips it (DQ-8).

## Log

- 2026-12-24 Claude — v0.1.1 released at the owner's word ("Yes" to push, tag v0.1.1 and turn on GitHub Pages), and the published files checked as described under Current State.

- 2026-12-24 Claude — Prepared v0.1.1 so the website can publish `/foci-prep/`: release workflow, packaging script and check, `VERIFY.md` (the website links to it and it did not exist), `SETUP.md`, README brought up to date (it still said "in design"), and `verify` now finds the build by the source's version because two releases are in `01_TOOL`. Wrote the owner's decision sheet; nothing on it is implemented. Gate 3 not started. Nothing pushed.

- 2026-12-14 Claude — Recorded the v0.1.0 publication this handoff had not caught up with (repository public, tag and release 2026-12-13). PR #1 opened and merged at the owner's word ("Merge my pre-launch work. I've approved"): LICENSE kept to the plain MIT text so GitHub detects it; `verify` passed on the PR and on `main`. Found: the release has no `SHA256SUMS.txt` and Pages is not enabled, which the website's demo parity check needs (see Next).

- 2026-12-13 — Gate 2 approved by the owner. OD-7 closed: DCSA pages read 2026-12-13 and the 106 rules re-checked (no rule change). Pre-release wording and path cleanup committed locally. Checks: suite 2109 pass, 0 fail; browser smoke passes on release and demo; all build and check scripts pass. Nothing pushed. Next: publish v0.1.0.

- 2026-12-13 — Final check of the re-check fixes: no open Blocker, Major or Minor; F-2 wording fixed ("this release"); F-1 accepted. Checks: suite 2109 pass, 0 fail; browser smoke passes on release and demo; all build and check scripts pass. Final review committed locally. Nothing pushed. Next: Gate 2.
- 2026-12-13 — Re-check fixes committed on local branch `build/v1` (all management positions for Q4, observer ties for SC-3, unreadable snapshots kept untouched, CI actions pinned by SHA). Checks: suite 2109 pass, 0 fail; browser smoke passes on release and demo; all build and check scripts pass. Nothing pushed. Next: reviewer's final check, then Gate 2.
- 2026-12-13 — Build-review fixes committed on local branch `build/v1` (escaping sweep, snapshot schema validation, hash-based CSP, rule amendments OD-13 to OD-15). Checks: suite 1885 pass, 0 fail; browser smoke passes on release and demo; all build and check scripts pass. Nothing pushed. Next: reviewer re-check of the fixes, then Gate 2.
- 2026-12-13 — S12 committed on local branch `build/v1` (browser smoke, demo build, documents, CI workflow, no-network walk-through). Checks: suite 1643 pass, 0 fail; browser smoke passes; all build and check scripts pass. All twelve slices are now committed locally. Nothing pushed. Next: reviewer audit (opus), then Gate 2.
- 2026-12-12 — Gate 1 passed: owner approved `docs/DESIGN.md` with all twelve recommendations (OD-1 to OD-12). Gate 1 approval committed on `design/gate-1`; local branch `build/v1` opened for the build. Nothing pushed.
- 2026-12-12 12:35 Claude — Research and design written and committed on local branch `design/gate-1` (nothing pushed, no remote). Awaiting the owner's Gate 1 approval of `docs/DESIGN.md` and decisions OD-1 to OD-12; build slices per DESIGN.md section 15 come after.
- 2026-12-12 11:53 Claude — Scaffolded the repository (LICENSE copied from the reference clone, .gitignore, README, CLAUDE.md, HANDOFF.md, orchestration log, agent definitions) and made the first commit on `main`. `docs/research/` is excluded from that commit because another agent is writing there.
- 2026-12-12 — Owner confirmed the Gate 0 decisions listed under Current State; reference clone cloned to `../sf328-ref` at v1.0.0 (019e17d).
