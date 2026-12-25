- **TEMPLATE** (TEMPLATE-15): `@gameslate/sdk/testing` exports `playAsNext`, the walk that plays a
  pack's walkthrough as the Next step and lists each held-back name a step's title gives away, for a
  plugin's own tests (the template's next-step test uses it). Never import it from `live.ts`. A new
  entry; a plugin whose tests import it needs this sdk version in its devDependency.
