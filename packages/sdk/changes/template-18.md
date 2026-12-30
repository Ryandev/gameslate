- **NEXT** (TEMPLATE-18): `@gameslate/sdk/testing` exports `playOutOfOrder(catalogue, needed, story?)`, for a plugin's own
  tests. `needed` lists the steps the story can't go on without, each with those that must be done before it. It gives a line
  for each needed step Next would keep a player from: its chapter comes after one that ends on a step they can leave out, or
  its own chapter's last step can be done first, or one that waits for it is told in an earlier chapter. It throws when a step
  left out reads done all the same (a story told by one number): list what waits for it. Never import it from `live.ts`; a plugin whose tests import it needs this sdk
  version in its devDependency, and no `minSdk`.
