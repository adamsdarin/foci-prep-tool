#!/usr/bin/env python3
"""Build the single-file release from its one source.

    src/foci_app.html        the application (readable source)

The release is FOCI_Prep_Tool_v<version>.HTM. There is nothing to embed
except one thing: the SHA-256 hash of the single inline script block, which
the build computes and writes into the Content-Security-Policy meta in place
of the @@SCRIPT_HASH@@ marker (script-src allows that one block by hash, so no
injected inline script or event handler can run). The build otherwise
verifies the source and writes the same bytes. The output is byte-for-byte
reproducible, and --check rebuilds in memory and compares, so the committed
HTM cannot drift from its source, and re-derives the hash from the script in
the committed HTM and fails if the CSP does not carry it.

Adapted from the SF 328 tool's build_release.py (sf328-ref v1.0.0, 019e17d,
MIT, same author).

Usage:
    python build_release.py            write the HTM
    python build_release.py --check    rebuild in memory and fail if the
                                       committed HTM differs
"""
import base64
import hashlib
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, "src", "foci_app.html")

# The pinned Content-Security-Policy: the single source of truth (DESIGN.md
# section 11). The CSP meta in the source must carry exactly this template, and
# the release carries it with the marker replaced by the base64 SHA-256 of the
# one script block. Changing it is meant to be a deliberate, reviewed edit.
HASH_MARKER = "@@SCRIPT_HASH@@"
PINNED_CSP = (
    "default-src 'none'; script-src 'sha256-@@SCRIPT_HASH@@'; style-src 'unsafe-inline'; "
    "img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; "
    "base-uri 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'"
)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def fail(msg):
    sys.exit("build_release: " + msg)


def read_bytes(path):
    with open(path, "rb") as fh:
        return fh.read()


def version_of(app):
    m = re.search(r"const RELEASE_VERSION='(\d+\.\d+\.\d+)';", app)
    if not m:
        fail("RELEASE_VERSION not found in " + APP)
    ver = m.group(1)
    # The title and the header label are what a user sees; they have to agree
    # with the constant the code reports, or a screenshot names the wrong build.
    if "<title>FOCI Prep Tool v%s</title>" % ver not in app:
        fail("<title> does not say v%s" % ver)
    if '<small id="relLabel">v%s</small>' % ver not in app:
        fail("header label does not say v%s" % ver)
    return ver


CSP_META = r'<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>'
SCRIPT_BLOCK = re.compile(r"<script\b[^>]*>(.*?)</script>", re.S | re.I)


def script_hash(app):
    """Base64 SHA-256 of the text of the single inline script block, which is
    what a CSP hash source names (the bytes between the tags, as UTF-8)."""
    blocks = SCRIPT_BLOCK.findall(app)
    if len(blocks) != 1:
        fail("expected exactly one script block, found %d" % len(blocks))
    return base64.b64encode(hashlib.sha256(blocks[0].encode("utf-8")).digest()).decode("ascii")


def check_csp(app):
    metas = re.findall(CSP_META, app)
    if len(metas) != 1:
        fail("expected exactly one CSP meta tag, found %d" % len(metas))
    if metas[0] != PINNED_CSP:
        fail("CSP meta differs from PINNED_CSP in build_release.py")


def with_hash(app):
    """The source with the marker replaced by the script's own hash."""
    if app.count(HASH_MARKER) != 1:
        fail("the source must hold the %s marker exactly once" % HASH_MARKER)
    return app.replace(HASH_MARKER, script_hash(app))


def check_release_csp(release):
    """The committed release's CSP must be the pinned template with the hash of
    the release's own script block, and nothing else."""
    metas = re.findall(CSP_META, release)
    if len(metas) != 1:
        fail("the release must hold exactly one CSP meta tag, found %d" % len(metas))
    want = PINNED_CSP.replace(HASH_MARKER, script_hash(release))
    if metas[0] != want:
        fail("the release CSP does not carry the SHA-256 of its script block")
    if "unsafe-inline" in metas[0].split("script-src", 1)[1].split(";", 1)[0]:
        fail("script-src must not allow 'unsafe-inline'")


def check_content(app):
    if len(re.findall(r"<script\b", app, re.I)) != 1 or len(re.findall(r"</script", app, re.I)) != 1:
        fail("the source must hold exactly one script block")
    for needle, why in (("<script src", "<script src"), ('href="http', 'href="http'),
                        ("url(http", "url(http")):
        if needle in app.lower():
            fail("source contains " + why)
    if re.search(r"@import", app, re.I):
        fail("source contains @import")


def build():
    app_raw = read_bytes(APP)
    if b"\r" in app_raw:
        # CRLF checkouts would change the output hash; .gitattributes pins LF.
        fail("src/foci_app.html has CR line endings")
    app = app_raw.decode("utf-8")
    ver = version_of(app)
    check_csp(app)
    check_content(app)
    release = with_hash(app)
    check_release_csp(release)
    return ver, release.encode("utf-8")


def main(argv):
    ver, data = build()
    dst = os.path.join(HERE, "FOCI_Prep_Tool_v%s.HTM" % ver)
    if "--check" in argv:
        if not os.path.exists(dst):
            fail("%s does not exist; run build_release.py" % os.path.basename(dst))
        have = read_bytes(dst)
        check_release_csp(have.decode("utf-8"))
        if have != data:
            fail("%s (%s) differs from a fresh build (%s); rebuild and commit"
                 % (os.path.basename(dst), sha256(have), sha256(data)))
        print("OK  %s matches its sources  sha256 %s" % (os.path.basename(dst), sha256(data)))
        return
    with open(dst, "wb") as fh:
        fh.write(data)
    print("wrote %s  %d bytes  sha256 %s" % (os.path.basename(dst), len(data), sha256(data)))


if __name__ == "__main__":
    main(sys.argv[1:])
