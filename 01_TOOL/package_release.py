#!/usr/bin/env python3
"""Stage what a release ships, and check it, the same way everywhere.

The release workflow runs this with --tag; the verify workflow runs it with
--check on every push; a maintainer can run either before tagging. Keeping the
rules here rather than in the workflow means a mistake shows up before a tag is
public, not after.

What it stages:
    <out>/dist/   the release, the demo, VERIFY.md, the manual, the security
                  fact sheet, the rule catalog, and SHA256SUMS.txt over them
    <out>/site/   index.html, the demo byte for byte, for GitHub Pages

fsotools.ai's demo parity check reads SHA256SUMS.txt, expects exactly one
*_DEMO.HTM line in it, and compares that hash with the page GitHub Pages
serves. check_stage() below holds a staged release to the same rule.

Follows the staging steps of the SF 328 tool's release.yml (MIT, same author).

Usage:
    python 01_TOOL/package_release.py --tag vX.Y.Z [--out DIR]   stage a release
    python 01_TOOL/package_release.py --check                    stage in a temporary
                                                                 folder and test the checks
    python 01_TOOL/package_release.py --locate                   print build= and demo=
"""
import argparse
import hashlib
import re
import shutil
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True
import make_demo

ROOT = Path(__file__).resolve().parents[1]
SUMS = "SHA256SUMS.txt"
DOCS = ("VERIFY.md",
        "02_DOCS/FOCI_Prep_Tool_User_Manual.md",
        "02_DOCS/FOCI_Prep_Tool_Security_Fact_Sheet.md",
        "02_DOCS/FOCI_Rule_Catalog.md")
# The documents that must name the release they are attached to.
VERSIONED = DOCS[1:]


class Problem(Exception):
    pass


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def locate():
    """The release named by RELEASE_VERSION in the source, its demo, its version.

    Earlier releases stay in 01_TOOL, so "the newest file there" is not a safe
    rule; the source's own version is."""
    build = make_demo.release_path()
    demo = build.with_name(build.stem + "_DEMO.HTM")
    for f in (build, demo):
        if not f.exists():
            raise Problem("%s does not exist; run build_release.py and make_demo.py" % f.name)
    return build, demo, re.search(r"_v(\d+\.\d+\.\d+)$", build.stem).group(1)


def check_documents(version):
    changelog = (ROOT / "01_TOOL/CHANGELOG.md").read_text(encoding="utf-8")
    if not re.search(r"^## v%s\b" % re.escape(version), changelog, re.M):
        raise Problem("CHANGELOG.md has no ## v%s entry" % version)
    for rel in VERSIONED:
        named = set(re.findall(r"FOCI Prep Tool v(\d+\.\d+\.\d+)", (ROOT / rel).read_text(encoding="utf-8")))
        if named != {version}:
            raise Problem("%s names release %s, not %s" % (rel, ", ".join(sorted(named)) or "nothing", version))


def stage(tag, out):
    """Write <out>/dist and <out>/site. Both must be absent or empty."""
    build, demo, version = locate()
    if tag != "v" + version:
        raise Problem("tag %s does not match the build, %s" % (tag, build.name))
    check_documents(version)
    dist, site = Path(out) / "dist", Path(out) / "site"
    for d in (dist, site):
        if d.exists() and any(d.iterdir()):
            raise Problem("%s is not empty; a leftover file would be shipped" % d)
        d.mkdir(parents=True, exist_ok=True)
    for f in (build, demo, *(ROOT / rel for rel in DOCS)):
        shutil.copyfile(f, dist / f.name)
    lines = ["%s  %s\n" % (sha256(f), f.name) for f in sorted(dist.iterdir())]
    (dist / SUMS).write_bytes("".join(lines).encode("utf-8"))
    shutil.copyfile(dist / demo.name, site / "index.html")
    check_stage(out)
    return build, demo


def check_stage(out):
    """Hold a staged release to what a downloader and the website will check."""
    dist, site = Path(out) / "dist", Path(out) / "site"
    sums = {}
    for line in (dist / SUMS).read_text(encoding="utf-8").splitlines():
        m = re.fullmatch(r"([0-9a-f]{64})  (\S+)", line)
        if not m:
            raise Problem("%s has a malformed line: %r" % (SUMS, line))
        sums[m.group(2)] = m.group(1)
    files = {f.name for f in dist.iterdir()} - {SUMS}
    if set(sums) != files:
        raise Problem("%s and dist/ list different files: %s" % (SUMS, ", ".join(sorted(set(sums) ^ files))))
    for name, want in sums.items():
        if sha256(dist / name) != want:
            raise Problem("%s does not match its line in %s" % (name, SUMS))
    demos = [n for n in sums if re.search(r"_DEMO\.HTML?$", n, re.I)]
    if len(demos) != 1:
        raise Problem("%s lists %d demo files, expected 1" % (SUMS, len(demos)))
    if [f.name for f in site.iterdir()] != ["index.html"]:
        raise Problem("site/ must hold index.html and nothing else")
    if sha256(site / "index.html") != sums[demos[0]]:
        raise Problem("site/index.html is not %s byte for byte" % demos[0])


def refuses(what, fn):
    try:
        fn()
    except Problem:
        return
    raise Problem("the checks did not refuse " + what)


def self_check():
    """Stage for real in a temporary folder, then show each check can fail."""
    build, demo, version = locate()
    tag = "v" + version
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        stage(tag, tmp / "good")
        refuses("a tag for another version", lambda: stage("v99.0.0", tmp / "tag"))
        refuses("a folder with leftovers", lambda: stage(tag, tmp / "good"))

        def spoiled(name, spoil):
            out = tmp / name
            shutil.copytree(tmp / "good", out)
            spoil(out)
            refuses(name, lambda: check_stage(out))

        spoiled("a changed demo page", lambda o: (o / "site/index.html").open("ab").write(b"\n"))
        spoiled("a changed release", lambda o: (o / "dist" / build.name).open("ab").write(b"\n"))
        spoiled("an unlisted file", lambda o: (o / "dist/extra.txt").write_text("x"))
        spoiled("an extra page", lambda o: (o / "site/other.html").write_text("x"))

        def second_demo(o):
            extra = o / "dist/Other_DEMO.HTM"
            extra.write_bytes(b"x")
            with (o / "dist" / SUMS).open("ab") as fh:
                fh.write(("%s  %s\n" % (sha256(extra), extra.name)).encode())
        spoiled("a second demo", second_demo)
    print("OK  %s stages: %s and %s, one demo in %s, the Pages page is the demo byte for byte"
          % (tag, build.name, demo.name, SUMS))


def main():
    ap = argparse.ArgumentParser(description="Stage or check a release.")
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--tag")
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--locate", action="store_true")
    ap.add_argument("--out", default=str(ROOT))
    args = ap.parse_args()
    if args.check:
        self_check()
    elif args.locate:
        build, demo, _ = locate()
        print("build=%s\ndemo=%s" % (build.relative_to(ROOT).as_posix(), demo.relative_to(ROOT).as_posix()))
    else:
        stage(args.tag, args.out)
        print((Path(args.out) / "dist" / SUMS).read_text(encoding="utf-8"), end="")


if __name__ == "__main__":
    try:
        main()
    except Problem as e:
        sys.exit("package_release: %s" % e)
