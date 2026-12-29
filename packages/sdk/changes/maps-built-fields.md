- **NEXT** (SETTINGS-716): `MapsBuilt` of state `none` has two optional fields, `someBuilt` (a stopped
  build left maps on the PC, so a page offers Delete) and `cancelled` (the last run was cancelled, by the
  player's no or a delete, so the PC builds nothing by itself). Both are `true` or left out, and an older
  daemon leaves them out, so a page that reads neither behaves as before.
