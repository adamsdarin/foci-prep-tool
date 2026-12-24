# FOCI Prep Tool

A standalone, offline, single-file HTML tool for preparing a Foreign Ownership, Control or Influence (FOCI) review.

- **Try it with sample data:** <https://adamsdarin.github.io/foci-prep-tool/>. Every name in it is invented.
- **Download it:** the `FOCI_Prep_Tool_v*.HTM` file in the [latest release](https://github.com/adamsdarin/foci-prep-tool/releases/latest). Open it in Chrome or Edge. There is no install, account or network use.
- **Check the file first:** [VERIFY.md](VERIFY.md).

You enter an entity's baseline structure, then build scenarios of proposed real-world changes. For each scenario the tool re-evaluates the SF 328 questions against the baseline, lists the FOCI factors that remain, classifies the outcome, gives the likely mitigation instrument tier as an indication only, and flags reporting duties for cleared entities. The tool does not suggest changes.

An adopted scenario can be exported as a JSON file laid out for the SF 328 tool ([sf328-interactive-source](https://github.com/adamsdarin/sf328-interactive-source)). That tool cannot import the file yet.

**Drafting aid only.** DCSA decides whether an entity is under FOCI and how it must be mitigated. The SF 328 is certified under 18 U.S.C. § 1001, and its answers must reflect the structure actually adopted. Not affiliated with, endorsed by or approved by DCSA or any U.S. Government agency. Not accredited for classified processing.

Records stay in your browser, unencrypted. A filled-in SF 328 is CUI, and this tool holds the same facts: read [SECURITY.md](SECURITY.md) and the [security fact sheet](02_DOCS/FOCI_Prep_Tool_Security_Fact_Sheet.md) before entering real data.

## Documents

- [User manual](02_DOCS/FOCI_Prep_Tool_User_Manual.md)
- [Rule catalog](02_DOCS/FOCI_Rule_Catalog.md), generated from the build
- [Changelog](01_TOOL/CHANGELOG.md)
- [How it is tested](01_TOOL/RUN_TESTS.md) and [how it is released](SETUP.md)

License: MIT, for the code, markup and stylesheets written for this project. It does not cover the SF 328 itself, which is a work of the U.S. Government.
