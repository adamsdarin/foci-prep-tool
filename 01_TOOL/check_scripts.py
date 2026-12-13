#!/usr/bin/env python3
"""Syntax-check every <script> block in the release and the demo.

A syntax error in one script block does not fail loudly. The browser drops
that block, runs the rest, and the tool half-works, which looks fine. jsdom
drops it the same way, so the regression suite can pass while a whole block
is dead. This runs first for that reason.

Adapted from the SF 328 tool's check_scripts.py (sf328-ref v1.0.0, MIT, same author).
Run from anywhere: python 01_TOOL/check_scripts.py

Exit status 0 if every block parses.
"""
import glob
import os
import re
import subprocess
import sys
import tempfile

TOOL = os.path.dirname(os.path.abspath(__file__))
BUILDS = sorted(glob.glob(os.path.join(TOOL, "FOCI_Prep_Tool_v*.HTM")))
BLOCK = re.compile(r"<script\b([^>]*)>(.*?)</script>", re.S | re.I)

if not BUILDS:
    sys.exit("no builds found in %s" % TOOL)
failures = 0
for build in BUILDS:
    name = os.path.basename(build)
    checked = 0
    for i, (attrs, body) in enumerate(BLOCK.findall(open(build, encoding="utf-8").read()), 1):
        if re.search(r"\bsrc\s*=", attrs, re.I) or not body.strip():
            continue
        m = re.search(r"\btype\s*=\s*[\"']?([^\"'\s>]+)", attrs, re.I)
        stype = m.group(1).lower() if m else "text/javascript"
        if stype not in ("text/javascript", "application/javascript", "module"):
            continue
        with tempfile.NamedTemporaryFile("w", suffix=".mjs" if stype == "module" else ".js",
                                         delete=False, encoding="utf-8") as fh:
            fh.write(body)
            path = fh.name
        try:
            r = subprocess.run(["node", "--check", path], capture_output=True, text=True)
            checked += 1
            if r.returncode != 0:
                failures += 1
                print("FAIL %s block %d" % (name, i))
                print(r.stderr.strip()[:2000])
        finally:
            os.unlink(path)
    print("%-40s %2d block(s) checked" % (name, checked))

print("\nRESULT: %s" % ("all blocks parse" if not failures else "%d block(s) failed to parse" % failures))
sys.exit(1 if failures else 0)
