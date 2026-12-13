# Security

Adapted from the SF 328 tool's SECURITY.md. The FOCI Prep Tool is a drafting
aid, not a system of record.

## Reporting

Use GitHub, Security, Report a vulnerability (private disclosure), or open a
public issue if the finding is not sensitive. This is a personal project
maintained by one person: no SLA and no bounty. If something is genuinely
urgent, say so in the title.

## Scope

**In scope**: the application code in `01_TOOL/`:

- anything that causes the tool to make a network request;
- injection of attacker-controlled content into the page, a print view or an
  export, including through an imported backup file;
- data written anywhere but the browser's own storage for this file, or the
  files you choose to download;
- anything that lets a scenario be adopted, or the JSON export be written,
  without an adoption date, the attestation, a complete and current substance
  check, and no open errors;
- a result, comparison or export that omits a required statement, or that
  suggests a change to make (the tool is meant to describe, not advise);
- documentation that overstates what the tool or its checks do. That is a
  security finding here, not a typo.

**Out of scope:**

- The SF 328 itself, its instructions, 32 CFR Part 117, and DCSA's decisions
  about foreign ownership, control or influence.
- Whether a rule's wording is the right reading of its source. Report that as a
  defect against `docs/design/rules.md`.
- "The HTML file is large." It is one file with no third-party code; the build
  is reproducible from `01_TOOL/src/foci_app.html` (`build_release.py --check`).
- Anything that requires an attacker to already have write access to the user's
  filesystem or browser profile.

## Threat model, stated plainly

The tool is a static HTML file run locally in the user's own browser. It has no
server, no accounts, no authentication and **no network access**: a
Content-Security-Policy in the file (`default-src 'none'`, `connect-src 'none'`,
no remote fonts, scripts or images, no `unsafe-eval`) makes the browser block
fetches and resource loads, and the source contains no network API, `eval` or
`new Function`. Both are tested: in the source by the regression suite (T1),
and in a real browser by `browser_smoke.js`, which shows a page `fetch` being
blocked (T14). A CSP does not govern top-level navigation, so the policy also
limits scripts: `script-src` names only the SHA-256 hash of the page's one
inline script block (no `'unsafe-inline'`), computed by the build and checked by
`build_release.py --check`, so injected markup cannot run an inline handler or
script. The smoke test injects such markup and shows it does not run. Exports
are written only when you click, as ordinary downloads.

The realistic risks are narrow:

1. **Supply chain.** The file you run should be the file built from the source
   you can read. `build_release.py --check` rebuilds it byte for byte, and the
   verify workflow runs that on every push.
2. **Untrusted input.** A backup file may come from someone else. It is parsed
   as JSON, checked against its record count and SHA-256, refused over 20 MB,
   stripped of prototype keys, and normalized before anything is shown. The
   frozen snapshot of each adopted scenario is checked against a schema (as a
   copy in memory, so what is shown or exported is only ever the checked copy),
   and a file holding one that fails is refused. A snapshot already in storage
   that this release cannot read is kept exactly as stored and never shown or
   exported; a backup writes it as stored, after asking whether to include the
   records that hold one. Every value placed into generated HTML is escaped,
   whatever its type.
3. **Correctness.** A result that understates foreign ownership, control or
   influence can do more harm than a memory-safety bug. A safeguard that stays
   silent when it should not (the substance check, the required statements,
   export gating) is treated as a security issue.

## What is deliberately not defended against

- **The contents of your browser's storage.** Records are saved to IndexedDB on
  your own machine, **unencrypted** (owner decision OD-10). Anyone with access to
  that browser profile can read them. A filled-in SF 328 is CUI (PROPIN,
  FEDCON), and the tool's export carries its answers; use the tool only on a
  machine and browser profile approved for that, and handle exports and backups
  under your CUI procedures. The tool does not encrypt files.
- **A forged backup.** The SHA-256 in a backup detects damage only. Anyone who
  edits a file can recompute it, so it is a checksum, not a signature, and it
  does not detect a deliberate edit. The checks above limit what a crafted file
  can do in the tool, but import only backups you made yourself or received
  through a channel you trust.
- **Exports once they leave the tool.** The JSON export is an ordinary file.
- **This tool is not accredited for classified processing.** Do not enter
  classified information.
