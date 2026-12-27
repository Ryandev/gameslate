- **NEXT** (MAP-553 to MAP-557, #832): a pin of kind `exit` may carry `backTo: 'came-from'`, for the
  exit of a place shared by several doors (a shop, a fairy fountain, a grotto) that the game only
  knows from where the player came in. It names no place (no `opensPlace`, no `area`). On a place
  the player opened by tapping an exit, a tap on it opens the place just left and it lights on
  arrival; reached any other way (following the player, the Whole map, the place list) it opens its
  card. The core never reads the exit's label. An older core ignores the field and opens the card,
  so a plugin using it requires the sdk that holds it.
