- **NEXT** (RELPAGE-01 to RELPAGE-13): a new plugin repo's release has a page players can read, made from
  `release-notes/<version>.md`, which is written before the tag: a title, what to do first, and a few bullets
  per game that changed, with the change log folded below. `node tools/release-page.mjs check <version>` says
  what is missing, and the release stops without notes that fit what changed. An existing repo takes
  `tools/release-page.mjs`, `release-notes.mjs`, `release-private.mjs`, `release-draft.mjs`, `plugin/release-page.test.ts` and the
  template's `.github/workflows/release.yml` (with its own id for `{{id}}`) together.
