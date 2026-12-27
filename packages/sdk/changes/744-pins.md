- **NEXT** (MISSIONS-55 to MISSIONS-58, ITEMS-91, #744): a mission, a timeline entry and an item
  guide or Ref entry may carry `pins`, where the next part is: `{ when?, pinId, locationId }` tried
  in order, the first whose `when` is met gets the "Show on map" button. A mission's or timeline
  entry's goes with the row done; an entry's `pins` takes the place of `pinId`. New
  `catalogueRowPins` and `rowPinProblems(rows, places)` let a pack's test check the pins against the
  maps it builds; `findRowPin` and `findEntryPin` say which pin shows. An older core refuses a
  mission or entry with `pins`, so a plugin using them declares `minSdk` for this version.
