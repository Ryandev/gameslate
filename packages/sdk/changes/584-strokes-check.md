- **NEXT** (MAP-453, #584): new export `strokesAtEveryHeight(drawing)` lists the indexes of the layers
  of a floorplan drawing with `heights` that Hybrid would draw at every height: a stroked layer that
  is not marked `ground` or `walls`, has paths, is no cell-areas layer, and is in an ink the app does
  not keep for fills. It lists nothing for a drawing with no `heights`; a plugin tests that it
  returns none, so a temple's outline does not show every storey's edges at once.
