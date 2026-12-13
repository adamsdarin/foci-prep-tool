#!/usr/bin/env python3
"""Build the demo: the current release with the fictitious seed appended.

The demo is the release plus 01_TOOL/demo_seed.html, nothing else, so what a
visitor tries is what an organization would run. The one change to the release
bytes is in the Content-Security-Policy: the seed is a second inline script,
so script-src names its SHA-256 hash after the application's own (still no
'unsafe-inline'). The main release is read, never written. --check rebuilds in memory and fails if the
committed demo differs; CI runs it.

Adapted from the SF 328 tool's make_demo.py (sf328-ref v1.0.0, MIT, same author).

Usage:
    python 01_TOOL/make_demo.py            write FOCI_Prep_Tool_v<version>_DEMO.HTM
    python 01_TOOL/make_demo.py --check    fail if the committed demo differs
"""
import base64
import hashlib
import re
import sys
from pathlib import Path

import build_release

TOOL = Path(__file__).resolve().parent
APP = TOOL / "src" / "foci_app.html"


def release_path():
    m = re.search(r"const RELEASE_VERSION='(\d+\.\d+\.\d+)';", APP.read_text(encoding="utf-8"))
    if not m:
        raise SystemExit("RELEASE_VERSION not found in " + str(APP))
    return TOOL / ("FOCI_Prep_Tool_v%s.HTM" % m.group(1))


def demo_bytes(release, seed):
    """The release with the seed script's hash added to script-src, then the seed."""
    text = release.decode("utf-8")
    blocks = build_release.SCRIPT_BLOCK.findall(seed.decode("utf-8"))
    if len(blocks) != 1:
        raise SystemExit("demo_seed.html must hold exactly one script block, found %d" % len(blocks))
    seed_hash = base64.b64encode(hashlib.sha256(blocks[0].encode("utf-8")).digest()).decode("ascii")
    own = "script-src 'sha256-%s'" % build_release.script_hash(text)
    if text.count(own) != 1:
        raise SystemExit("the release CSP does not carry its own script hash; run build_release.py")
    text = text.replace(own, own + " 'sha256-%s'" % seed_hash)
    return text.encode("utf-8") + seed


def build_demo(check=False):
    official = release_path()
    if not official.exists():
        raise SystemExit("%s does not exist; run build_release.py" % official.name)
    output = official.with_name(official.stem + "_DEMO.HTM")
    payload = demo_bytes(official.read_bytes(), (TOOL / "demo_seed.html").read_bytes())
    if check:
        if not output.exists() or output.read_bytes() != payload:
            raise SystemExit("%s does not match %s + demo_seed.html; run make_demo.py" % (output.name, official.name))
        print("Demo parity verified:", output.name)
    else:
        output.write_bytes(payload)
        print("Built", output.name, len(payload), "bytes")
    return output


if __name__ == "__main__":
    build_demo("--check" in sys.argv)
