- **NEXT** (MISSIONS-77, #1373): a timeline entry (`ui.timelines`) may leave out `status`: it is drawn plain (no pill, not dimmed) and
  "hide completed" never hides it, for a list of values only, such as a game's best results. **A plugin whose entries leave out `status`
  sets `minSdk` to NEXT**: an older core refuses the whole view. An entry with a status is drawn as before.
