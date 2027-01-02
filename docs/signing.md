# Signing tester builds

The tester's build installs an update only when its files are signed by the release key, and the
release key is named in a statement signed by the root key built into the tester's zip. The whole
design, its criteria and what each check stops: `docs/specs/updates.md` (**Decided**, the
maintainer, 2026-12-17, #37).

Agents never make, read or copy these keys, and never set the secret
(`.claude/rules/security-design.md`). Until the steps below are done, the build carries no root
key: its Settings say "Updates are off: this build has no update key", and every `v*` release run
fails at its signing step by design.

## Once

1. Make the root key on your own machine, outside the repo, at a terminal (it asks for a
   passphrase twice, at least 12 characters):
   `node tools/signing-keys.mjs root-key ~/.mabel-keys/root.key`.
   Commit the `deploy/update-keys/root.json` it writes (the public key). Back the key file up
   offline, with its passphrase kept apart.
2. Make the release key: `node tools/signing-keys.mjs release-key ~/.mabel-keys/release.key`.
   It prints the public key.
3. Sign the statement naming it:
   `node tools/signing-keys.mjs statement --root ~/.mabel-keys/root.key --release <the printed public key> --serial 1`
   (it asks for the passphrase; `--days` sets how long it lasts, 180 by default, 400 at most).
   Commit `deploy/update-keys/release-key.json` and its `.sig`.
4. In the repo's settings, create the `release` environment:
   - a required reviewer: yourself, with "prevent self-review" off. This is the check a
     rewritten workflow can't remove: don't skip it;
   - deployment branches and tags: the tag rule `v*` only.

   Then a tag ruleset (Settings → Rules → Rulesets → New tag ruleset) on `v*` that limits
   creating, updating and deleting those tags to you.
5. Set the secret in that environment, straight from the file so it never shows on screen:
   `gh secret set MABEL_RELEASE_KEY --env release < ~/.mabel-keys/release.key`.
   Then delete the release key file, or keep it offline.

A release is then an annotated tag on `main`, its message made from `release-notes/2.5.0.md`
(`.claude/rules/commits-and-releases.md`, "The core's tag"; the release refuses any other message), pushed: the workflow builds, waits for your approval of the `release` environment, signs and
publishes. Settings shows the tag's message; the page on GitHub is made from the same notes. Before you approve, compare the zip's sha256
in the vouch job's summary (not the build job's: a dependency it ran could print an honest hash beside a changed zip) with your own `yarn package:windows` of the same commit: the sign job
vouches for whatever the build job wrote. The summary also holds the Linux tarball's sha256 and
`linux-manifest.json`'s, the Linux install's own signed entry. The tarball's can be compared the same
way with your own `yarn install --immutable`, `yarn build` and `node tools/package-release.mjs` of
the same commit, on the same Node (24): the script deletes `release/` first and packs what the
build left, so it needs that build. The archive itself is reproducible (sorted names, owner 0, time
0, fixed modes, a gzip header with no time: `tools/reproducible-tar.mjs`, tested), so two machines
differ only if their build output differs. **That `yarn build` gives the same bytes on a second
machine has not been shown yet**: the first release shows it. If the hashes differ, unpack both and
`diff -r` them before suspecting anything, and take this paragraph out if the builds can't match.

Two runs on GitHub's Windows machines go with a release, each started by hand:

- **Before the tag,** on the commit to be tagged: `gh workflow run windows-path.yml --ref <branch>`. It makes that
  commit the next release on a real Windows (WINDOWS-30 to 36); most changes to Mabel don't start it.
- **After it is published:** `gh workflow run windows-path-published.yml`. The published releases before it must
  become it by themselves (WINDOWS-29). Until this run the real update has been seen by nobody: a job named
  "NOT SEEN" had nothing newer to become. Then add the new release to its starts, with its Setup's sha256
  (`PUBLISHED` in `tools/windows-path-releases.mjs`).

A pull request or push to `main` that changes the release tooling runs a rehearsal of the same
workflow (UPDATES-28): the build, installer and vouch jobs, with no tag, no signing and no
release. A rehearsal never asks for the `release` environment, so an approval request for a run
that isn't a `v*` tag's is a fault: reject it (the signed plugin list's `plugin-list-<n>` tags are gone,
PLUGINS-107 in `docs/specs/plugins-separate.md`).

## Before the statement expires

A release fails when the statement has under 30 days left. Sign a new one with the next serial
and the same release key (`statement ... --serial 2`), commit it, and release as usual.

The Linux install line (`docs/specs/linux-install.md`) refuses a release whose statement has
ended, so it stops working for everyone the day the latest release's statement ends: put the new
statement on the latest release too (the `gh release upload` line below). It also refuses a
statement with a lower serial than the tag's `deploy/update-keys/release-key.json`, or the same
serial with other bytes, so commit a replacement before releasing with it.

## If the release key leaks

1. Sign a statement with the next serial naming a new release key, or `--release none` to stop
   all updates until you have one. Commit it.
2. Set the new key as the secret (step 5).
3. Put the statement on the latest release at once, so laptops see it before the next tag:
   `gh release upload <latest tag> deploy/update-keys/release-key.json deploy/update-keys/release-key.json.sig --clobber`.

A revoked or replaced release key still works for the Linux install through an older tag's own
statement, until that statement runs out (the install line takes the tag's statement as its floor,
LINUXINSTALL-30): to stop an older tag, take it down or let its statement end. A follow-up
ticket is for this (#740).

If the root key leaks or is lost, laptops can't be moved to a new one by an update: each tester
unpacks a new zip by hand.
