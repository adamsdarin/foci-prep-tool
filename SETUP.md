# Maintainer release procedure

GitHub serves the live demonstration from this repository: the release workflow
deploys the demo build to GitHub Pages as `index.html`. Pushing, tagging and
releasing each need the owner's approval (`CLAUDE.md`, Gate 2).

## One-time setup, before the first tag that uses `release.yml`

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.** The
   release workflow stops before publishing anything if this is not set.
2. **Settings → Environments → github-pages → Deployment branches and tags: add
   a tag rule `v*`.** The environment appears after step 1 and allows only the
   default branch until told otherwise, while a release runs on a tag. The
   workflow cannot check this one. If it is missing, the release is published
   and its `pages` job fails; add the rule and re-run that job.

The same two steps with `gh`:

```bash
gh api -X POST repos/adamsdarin/foci-prep-tool/pages -f build_type=workflow
gh api -X PUT repos/adamsdarin/foci-prep-tool/environments/github-pages -F "deployment_branch_policy[protected_branches]=false" -F "deployment_branch_policy[custom_branch_policies]=true"
gh api -X POST repos/adamsdarin/foci-prep-tool/environments/github-pages/deployment-branch-policies -f name="v*" -f type=tag
```

## Prepare

1. Set the version in `01_TOOL/src/foci_app.html` (`RELEASE_VERSION`, the
   `<title>` and the header label), `package.json`, `package-lock.json`, the
   user manual and the security fact sheet. Add a `## vX.Y.Z` entry to
   `01_TOOL/CHANGELOG.md`. Keep earlier `.HTM` files: they are the earlier
   releases.
2. Build: `python 01_TOOL/build_release.py`, then `python 01_TOOL/make_demo.py`,
   then `python 01_TOOL/make_rule_catalog.py`.
3. Run every check in [RUN_TESTS.md](01_TOOL/RUN_TESTS.md).

## Publish

1. Merge to `main` and wait for `verify` to pass on that commit.
2. `git tag vX.Y.Z`, then `git push origin vX.Y.Z`.
3. Check the release itself, not only the green tick: download the assets, then
   follow steps 1 and 3 of [VERIFY.md](VERIFY.md), including the live page.
4. In `fsotools-website`, review `/foci-prep/` against the new release, record
   the tag in `scripts/content/tool-demos.js` and run `npm run check-demos`. Its
   daily check fails until this is done.

Never replace an HTML file on a published release: its attestation binds those
exact bytes. A changed build is a new version.
