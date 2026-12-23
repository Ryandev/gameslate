# publish-sdk

`yarn publish:sdk` (`tools/publish-sdk.mjs`) publishes `@gameslate/sdk`, confirms the registry
lists the version, and only then tags `sdk-vX.Y.Z` (#204). Why: on 2026-12-21 the publish was
piped through grep and tail, which hid its failure, and the tag went out for a version npm
didn't have.

- **PUBSDK-01** It refuses, before publishing anything, when `packages/sdk/package.json` and
  `SDK_VERSION` name different versions, when the working tree has uncommitted changes, when
  HEAD is not a commit on `origin/main`, or when the version's tag already exists.
- **PUBSDK-02** The token comes from `.env.agent`'s `NPMJS_ACCESS_TOKEN` and reaches only the
  publish's environment; it is never printed, and the publish's output is shown with it blanked.
  A missing token is refused, naming the variable.
- **PUBSDK-03** A publish that exits non-zero for any reason but the registry's 409 "Cannot
  publish over previously staged version" fails the tool with no tag made.
- **PUBSDK-04** The tag is made only after the registry answers 200 for the version. A registry
  that keeps answering 404 for 45 minutes (by the tool's clock) fails the tool with no tag.
- **PUBSDK-05** A 409 "previously staged" is not a failure: the tool waits for the version to be
  listed, then tags. A version the registry already lists is not published again, only tagged.
