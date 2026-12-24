# Verifying this tool

For a security reviewer, an ISSM or an FSO who wants to check the file before
using it. Commands run from the repository root and need Python 3.9 or later;
step 1 needs GitHub's `gh`, and step 4 needs Node 24.

These steps apply to v0.1.1 and later. v0.1.0 has no attestation and no
`SHA256SUMS.txt`.

## 1. The file came from this repository's release workflow

```bash
gh attestation verify FOCI_Prep_Tool_vX.Y.Z.HTM --repo adamsdarin/foci-prep-tool
```

This checks a statement signed by GitHub's infrastructure that binds the file's
hash to this repository, the tagged commit and the workflow run that packaged
it. The author cannot forge it.

`SHA256SUMS.txt` in the release lists the hash of every other attached file. In
the folder you downloaded them to:

```bash
sha256sum -c SHA256SUMS.txt
```

On Windows, `Get-FileHash <file>` prints the hash to compare. These hashes show
that a download is intact. They are published by the author, so they do not show
who made it; the attestation does.

## 2. The release is built from the committed source

```bash
python 01_TOOL/build_release.py --check
```

This rebuilds the release from its one source, `01_TOOL/src/foci_app.html`, and
fails unless the result equals the committed `.HTM` byte for byte. It prints the
SHA-256, which should be the hash of the file you downloaded. The only
difference between the source and the release is the script's own hash, which the
build writes into the Content-Security-Policy.

## 3. The demonstration is the release plus sample data

```bash
python 01_TOOL/make_demo.py --check
python 01_TOOL/package_release.py --check
```

The first shows that the demo is the release with `01_TOOL/demo_seed.html`
added. The second stages a release the way the release workflow does and shows
that the page sent to GitHub Pages is that demo byte for byte. To check the live
page itself, compare these two hashes:

```bash
curl -s https://adamsdarin.github.io/foci-prep-tool/ | sha256sum
grep _DEMO.HTM SHA256SUMS.txt
```

## 4. The tests

```bash
npm ci --ignore-scripts
npm test
node 01_TOOL/browser_smoke.js FOCI_Prep_Tool_vX.Y.Z.HTM
```

[RUN_TESTS.md](01_TOOL/RUN_TESTS.md) says what each one covers. The browser test
opens the real file in Chrome or Edge and shows a network request from the page
being blocked. The same checks run in public on every push, in the `verify`
workflow.

## 5. Read the code

`01_TOOL/src/foci_app.html` is all of it; there is no third-party code. Starting
points: the Content-Security-Policy near the top, `esc` (how values are escaped
before they reach the page), `RULES` (every cross-check, also listed in the
[rule catalog](02_DOCS/FOCI_Rule_Catalog.md)) and `readBackup`.

## What this does not show

That the rules read the SF 328 and 32 CFR Part 117 correctly. The rule catalog
gives each rule's source so a person can check it. DCSA decides FOCI and
mitigation.
