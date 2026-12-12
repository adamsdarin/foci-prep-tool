# HANDOFF — FOCI Prep Tool

Last updated: 2026-12-12 by Claude

## Current State

Repository at `C:\Users\darin\src\foci-prep-tool`. Status: Gate 1 passed on 2026-12-12. The owner approved `docs/DESIGN.md` with all twelve recommendations (OD-1 to OD-12, section 16). The build is in progress on local branch `build/v1`, starting with slice S1 (skeleton), per DESIGN.md section 15.

Research and design are committed on `design/gate-1` (off `main`); the Gate 1 approval record is committed there too, and `build/v1` is cut from it:
- `docs/research/` holds four files (foci_sources, sf328, reg_117_foci, lever_map) with 17 open research questions. dcsa.mil returned 403; no citable cost figures were found, so none are in the design.
- `docs/DESIGN.md` and `docs/design/rules.md` hold the design (98 rules) and the owner decisions OD-1 to OD-12.

Nothing is pushed. No GitHub repository exists. Nothing is ready to use yet.

Gate 0 decisions (confirmed 2026-12-12): new public MIT repo `adamsdarin/foci-prep-tool`, separate from `sf328-interactive-source`; users are uncleared and cleared entities; the tool works through nine mitigation levers; cost tiers only where a cited source supports them; build in this folder with the SF 328 reference clone at `../sf328-ref` (read-only). Six agents are in `.claude/agents/`; orchestration rules are in `CLAUDE.md`; delegated tasks are in `docs/ORCHESTRATION_LOG.md`.

## Next

1. Build slice S1 (skeleton) on local branch `build/v1`, then the remaining slices in DESIGN.md section 15, in order.
2. Gate 2: the owner must approve any push, tag, release or repository creation. Until then, all work stays local.

## Open Questions

- Gate 2: owner approval for pushing `build/v1`, creating the GitHub repository, and any tag or release.

## Log

- 2026-12-12 — Gate 1 passed: owner approved `docs/DESIGN.md` with all twelve recommendations (OD-1 to OD-12). Gate 1 approval committed on `design/gate-1`; local branch `build/v1` opened for the build. Nothing pushed.
- 2026-12-12 12:35 Claude — Research and design written and committed on local branch `design/gate-1` (nothing pushed, no remote). Awaiting the owner's Gate 1 approval of `docs/DESIGN.md` and decisions OD-1 to OD-12; build slices per DESIGN.md section 15 come after.
- 2026-12-12 11:53 Claude — Scaffolded the repository (LICENSE copied from the reference clone, .gitignore, README, CLAUDE.md, HANDOFF.md, orchestration log, agent definitions) and made the first commit on `main`. `docs/research/` is excluded from that commit because another agent is writing there.
- 2026-12-12 — Owner confirmed the Gate 0 decisions listed under Current State; reference clone cloned to `../sf328-ref` at v1.0.0 (019e17d).
