# sdk changes

A change to `@mabelguide/sdk` adds its release-note bullet as its own file,
`packages/sdk/changes/<ticket>.md`, not as a bullet at the top of the README's `## Versions`
section. Why: every sdk PR put its bullet at the same spot, so the PRs conflicted with each other
and each re-merge cost a demo run and a CI wait. At publish the lead moves the files' bullets into
the README under the new version, in place of `**NEXT**`, and deletes the files.

A file holds the bullet as it should read, with the version left as `**NEXT**`:
`- **NEXT** (MAP-191, #517): what changed…`, a long bullet wrapped with its continuation lines
indented two spaces.

- **SDKCHG-01** Each file in `packages/sdk/changes/` (a missing folder is fine) is named
  `<ticket-or-topic>.md` (letters, digits and dashes) and holds one bullet that starts
  `- **NEXT** (` with ticket ids or `#` numbers in the brackets, then `): ` and the text; its other
  lines are continuation lines indented two spaces; it has no blank line and ends with one newline.
  A file that is anything else fails the test, naming the file and the rule.
- **SDKCHG-02** The `changes/` folder is not in the npm package: `packages/sdk/package.json`'s
  `files` lists folders one by one and names none that holds `changes/`.
