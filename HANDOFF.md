# HANDOFF — FOCI Prep Tool

Last updated: 2026-12-12T11:53:50-06:00 by Claude

## Current State

Repository created at `C:\Users\darin\src\foci-prep-tool` on `main`. Status: in design; nothing is built and nothing is ready to use.

Gate 0 decisions were confirmed by the owner:
- New public MIT repository `adamsdarin/foci-prep-tool`, separate from `sf328-interactive-source`. No remote exists yet and nothing has been pushed.
- Users are both uncleared (pre-FCL) entities and cleared entities. Cleared entities get changed-condition and material-change reporting warnings.
- The tool works through nine mitigation levers.
- Cost tiers appear only where a cited source supports them; they are never invented.
- Build happens in this folder, with the SF 328 reference clone at `../sf328-ref` (read-only).

Six agents are defined in `.claude/agents/` (architect, implementer, mechanic, regulatory-researcher, reviewer, test-writer). Orchestration rules are in `CLAUDE.md`; delegated tasks are recorded in `docs/ORCHESTRATION_LOG.md`.

Repository scaffold is committed on `main` as the first commit.

## Next

1. Regulatory research into `docs/research/` (regulatory-researcher, in progress: `docs/research/foci_sources.md`). Every regulatory fact needs a citation there; unreachable sources are reported, not filled from memory.
2. Draft `docs/DESIGN.md` (architect, opus), then present it for Gate 1.
3. Hold all build work until Gate 1 is approved.

## Open Questions

- None outstanding from the owner. Gate 1 (approval of `docs/DESIGN.md`) follows the design draft.

## Log

- 2026-12-12 11:53 Claude — Scaffolded the repository (LICENSE copied from the reference clone, .gitignore, README, CLAUDE.md, HANDOFF.md, orchestration log, agent definitions) and made the first commit on `main`. `docs/research/` is excluded from that commit because another agent is writing there.
- 2026-12-12 — Owner confirmed the Gate 0 decisions listed under Current State; reference clone cloned to `../sf328-ref` at v1.0.0 (019e17d).
