# FOCI Prep Tool: working rules

- Read `HANDOFF.md` first, then `docs/DESIGN.md` once it exists.
- This is an orchestrated build. The main session plans, delegates to the agents in `.claude/agents/` with self-contained task packets, and integrates. Route each task to the cheapest agent that can do it well; use opus only for design, regulatory interpretation and independent review. Escalate one tier after two failed attempts on the same task and log the reason in `docs/ORCHESTRATION_LOG.md`.
- Owner approval gates: Gate 1 approves `docs/DESIGN.md` before any build; Gate 2 approves any push, tag or release; Gate 3 approves the SF 328 importer work. Never cross a gate without the owner's yes.
- No regulatory fact without a citation recorded in `docs/research/`. If a source cannot be reached, say so; never fill it from memory.
- The safeguards are non-negotiable: the substance check, the required result statements, and export gating (Adopted, adoption date, attestation).
- `../sf328-ref` is a read-only reference clone of the SF 328 tool. Never modify it.
- No personal information, case narratives, credentials or classified information in Git or handoff files.
