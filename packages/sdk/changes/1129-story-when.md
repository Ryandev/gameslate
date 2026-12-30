- **NEXT** (MISSIONS-67 to MISSIONS-72, #1129): a walkthrough's chapter and step may carry a `when` (a
  condition): which of a game's stories it belongs to. While it isn't met, or can't be read yet, it
  isn't there: not drawn, not counted, never Next, no mark on the Map, and a chapter left with no
  step goes too. (A Ref `when` that can't be read is still drawn.) `walkthroughNow(walkthrough,
  state, ctx)` gives the walkthrough as it is now, and `findNextStep` and `walkthroughReach` ask it
  themselves. While a step whose `when` can't be read may come first, `findNextStep` gives null, and
  `readNext` tells that (`unread`) from nothing left (`none`). `playAsNext(catalogue, story)` in
  `@gameslate/sdk/testing` plays one story at a time, and throws when a step waits for a story it
  wasn't given. With stories told apart by a flag or a counter it can't tell that one was forgotten,
  so pass each one. A pack without `when` is unchanged. **A plugin that sets a walkthrough `when` sets `minSdk` to this
  version**: the schema is strict, so an older core refuses it.
