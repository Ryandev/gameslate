- **NEXT** (MAP-579 to MAP-581, #1064): a map layer's `drawnWhen` (a condition per cell id, the ids
  `exploredWhen` takes) draws a cell only while its condition is met, at every spoiler level,
  Everything too: for the game's own marks on a map (a door scribbled shut, the same door open).
  A condition not read draws nothing. `cellViewFor` reads it first; `layerHidesCells` is true for a
  layer that has it at every level. New `layerHoldsCellsBack(layer, level)` is the old meaning of
  `layerHidesCells`: what spoilers hold back (`exploredWhen`, `secretWhen`, below Everything). A
  plugin using `drawnWhen` requires the sdk that carries it: an older core strips the field and
  draws both forms of a mark.
