#!/usr/bin/env python3
"""Generate the reviewable rule catalog from the shipped build.

Every cross-check the tool runs is a claim about the SF 328, its instructions
or 32 CFR Part 117. The residual risk is an enforced rule that is wrong, and
only a person reading the claims against the sources finds that. This catalog
exists so it can be done without reading JavaScript.

It is derived from the build on every run (dump_rules.js loads the file and
reads RULES), never kept by hand, so it cannot say something the build does
not do.

Adapted from the SF 328 tool's make_rule_catalog.py (sf328-ref v1.0.0,
019e17d, MIT, same author).

Usage:  python 01_TOOL/make_rule_catalog.py [--check]
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOL = ROOT / "01_TOOL"
OUT = ROOT / "02_DOCS" / "FOCI_Rule_Catalog.md"
DUMP = TOOL / "dump_rules.js"
APP = TOOL / "src" / "foci_app.html"

SEV = {"error": "Error", "warn": "Warning", "info": "Note"}
SEV_ORDER = {"error": 0, "warn": 1, "info": 2}


def cell(s):
    """Markdown table cells cannot hold a pipe or a line break."""
    return str(s).replace("|", "\\|").replace("\n", " ").strip()


def newest_build():
    ver = re.search(r"const RELEASE_VERSION='(\d+\.\d+\.\d+)';", APP.read_text(encoding="utf-8")).group(1)
    return TOOL / ("FOCI_Prep_Tool_v%s.HTM" % ver)


def dump(build):
    r = subprocess.run(["node", str(DUMP), str(build)], capture_output=True, text=True, encoding="utf-8")
    if r.returncode != 0:
        raise SystemExit("dump_rules.js failed (is jsdom installed? npm ci --ignore-scripts):\n" + r.stderr[-1500:])
    return json.loads(r.stdout)


def build_doc():
    build = newest_build()
    d = dump(build)
    rules = d["rules"]
    ids = [r["id"] for r in rules]
    if len(set(ids)) != len(ids):
        raise SystemExit("duplicate rule ids in the build: %s" % sorted(i for i in ids if ids.count(i) > 1))
    count = {k: sum(1 for r in rules if r["sev"] == k) for k in SEV}
    if sum(count.values()) != len(rules):
        raise SystemExit("a rule has a severity this catalog does not know: %s"
                         % sorted({r["sev"] for r in rules} - set(SEV)))

    L = []
    L.append("# FOCI Prep Tool v%s: rule catalog" % d["release"])
    L.append("")
    L.append("Generated from `%s` by `01_TOOL/make_rule_catalog.py`. Do not edit by hand;"
             " the check fails if this file and the build disagree." % build.name)
    L.append("")
    def n(k, one, many):
        return "%d %s" % (count[k], one if count[k] == 1 else many)
    L.append("Form: %s. %d rules: %s, %s, %s."
             % (d["edition"], len(rules), n("error", "error", "errors"), n("warn", "warning", "warnings"), n("info", "note", "notes")))
    L.append("")
    L.append("- **Error**: blocks adoption (and so export); the result is shown as provisional.")
    L.append("- **Warning**: needs a human decision; can be marked reviewed with a note kept on the record.")
    L.append("- **Note**: information only.")
    L.append("")
    L.append("Each rule's reason and reference are the text the tool shows beside the finding."
             " Read them against the sources; a rule that says more than its reference supports"
             " is a defect, even though nothing fails. Source IDs are defined in"
             " `docs/research/foci_sources.md`.")
    L.append("")

    areas = []
    for r in rules:
        if r["area"] not in areas:
            areas.append(r["area"])
    L.append("## Rules")
    for area in areas:
        L.append("")
        L.append("### " + area)
        L.append("")
        L.append("| ID | Severity | Rule | Why | Reference |")
        L.append("|---|---|---|---|---|")
        for r in sorted((x for x in rules if x["area"] == area), key=lambda x: (SEV_ORDER[x["sev"]], x["id"])):
            L.append("| %s | %s | %s | %s | %s |" % (r["id"], SEV[r["sev"]], cell(r["title"]), cell(r["why"]), cell(r["ref"])))
    return "\n".join(L) + "\n"


def main():
    doc = build_doc()
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != doc:
            print("RULE CATALOG: does not match the build; run python 01_TOOL/make_rule_catalog.py")
            return 1
        print("RULE CATALOG: PASS (matches the build)")
        return 0
    OUT.parent.mkdir(exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(doc)
    print("wrote " + os.path.relpath(OUT, ROOT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
