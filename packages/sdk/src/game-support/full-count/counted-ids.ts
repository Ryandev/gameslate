/*
 * Which features code counts (docs/specs/game-support.md, SUPPORT-51): a mark on one of these is
 * checked, and on any other stands on what somebody saw. `counted-ids.test.ts` holds both to the count.
 */

/** Counted from the pack alone. */
export const COUNTED_FROM_PACK: readonly string[] = [
    'items.countOpensList',
    'missions.side',
    'missions.rewards',
    'missions.progress',
    'missions.hiddenUntilReached',
    'look.colours',
    'ref.waysOn',
];

/** Counted once the built maps are there too. */
export const COUNTED_WITH_MAPS: readonly string[] = [
    'map.enemyPictures',
    'map.bosses',
    'map.bossPictures',
    'map.people',
    'map.peoplePictures',
    'map.itemPictures',
    'map.holds',
    'map.tapExit',
    'map.pinGroups',
    'missions.stepPictures',
    'missions.collectiblesOnMap',
    'look.logo',
    'look.tabIcons',
    'ref.enemies',
    'ref.enemyPictures',
    'ref.bosses',
    'ref.bossPictures',
    'ref.enemyStats',
    'ref.enemyDrops',
    'ref.enemyPlaces',
    'ref.peoplePictures',
    'chat.roomThings',
];
