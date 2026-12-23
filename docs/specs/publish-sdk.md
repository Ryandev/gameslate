# publish-sdk

`yarn publish:sdk` (`tools/publish-sdk.mjs`) publishes `@gameslate/sdk`, confirms the registry
lists the version, and only then tags `sdk-vX.Y.Z` (#204). Why: on 2026-12-21 the publish was
piped through grep and tail, which hid its failure, and the tag went out for a version npm
didn't have.

- **PUBSDK-01** It refuses, before publishing anything, when `packages/sdk/package.json` and
  `SDK_VERSION` name different versions, when the working tree has uncommitted changes, when
  HEAD is not a commit on `origin/main`, or when the version's tag already exists. HEAD is read once
  at the start and that commit is the one tagged, however long the wait. Before publishing it
  deletes `packages/sdk/lib` and refuses when git-ignored files remain under `build`, `bin` or
  `template`.
- **PUBSDK-02** The token comes from `.env.agent`'s `NPMJS_ACCESS_TOKEN` and reaches only the
  publish's environment; it is never printed, and the publish's output is shown with it blanked.
  A missing token, or no `.env.agent` at all, is refused, naming the variable. The build the
  publish runs (`prepack`) does not get the token.
- **PUBSDK-03** A publish that exits non-zero for any reason but the registry's 409 "Cannot
  publish over previously staged version" fails the tool with no tag made.
- **PUBSDK-04** The tag is made only after the registry answers 200 for the version. A registry
  that keeps answering 404, 429 or 5xx for 45 minutes (by the tool's clock) fails the tool with no
  tag; any other status fails it at once.
- **PUBSDK-05** A 409 "previously staged" is not a failure: the tool waits for the version to be
  listed, then tags. A version the registry already lists is not published again, only tagged. On
  all three paths (published now, staged, already listed) the registry's `gitHead` for the
  version must equal the commit to tag; when it differs or is missing, the tool refuses, naming
  both, and makes no tag.
