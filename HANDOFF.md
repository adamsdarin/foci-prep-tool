# HANDOFF — FOCI Prep Tool

Last updated: 2026-12-12T12:35:00-06:00 by Claude

## Current State

Repository at `C:\Users\darin\src\foci-prep-tool`. Status: in design; nothing is built and nothing is ready to use.

Research and design are written and committed as one local commit on branch `design/gate-1` (off `main`):
- `docs/research/` holds four files (foci_sources, sf328, reg_117_foci, lever_map) with 17 open research questions. dcsa.mil returned 403; no citable cost figures were found, so none are in the design.
- `docs/DESIGN.md` and `docs/design/rules.md` hold the design (98 rules) and the owner decisions OD-1 to OD-12 (section 16 of DESIGN.md).

Nothing is pushed. No remote exists. Nothing is built. Build work waits for Gate 1.

Gate 0 decisions (confirmed 2026-12-12): new public MIT repo `adamsdarin/foci-prep-tool`, separate from `sf328-interactive-source`; users are uncleared and cleared entities; the tool works through nine mitigation levers; cost tiers only where a cited source supports them; build in this folder with the SF 328 reference clone at `../sf328-ref` (read-only). Six agents are in `.claude/agents/`; orchestration rules are in `CLAUDE.md`; delegated tasks are in `docs/ORCHESTRATION_LOG.md`.

## Next

1. The owner's Gate 1 answers: approve `docs/DESIGN.md` and decide OD-1 to OD-12.
2. After Gate 1, build the slices in DESIGN.md section 15, in order.

## Open Questions

- Gate 1: approval of `docs/DESIGN.md` and owner decisions OD-1 to OD-12 (DESIGN.md section 16).

## Log

- 2026-12-12 12:35 Claude — Research and design written and committed on local branch `design/gate-1` (nothing pushed, no remote). Awaiting the owner's Gate 1 approval of `docs/DESIGN.md` and decisions OD-1 to OD-12; build slices per DESIGN.md section 15 come after.
- 2026-12-12 11:53 Claude — Scaffolded the repository (LICENSE copied from the reference clone, .gitignore, README, CLAUDE.md, HANDOFF.md, orchestration log, agent definitions) and made the first commit on `main`. `docs/research/` is excluded from that commit because another agent is writing there.
- 2026-12-12 — Owner confirmed the Gate 0 decisions listed under Current State; reference clone cloned to `../sf328-ref` at v1.0.0 (019e17d).
