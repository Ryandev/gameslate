/*
 * By pack id, the marks the game's own disc or cartridge test holds against its scripts, each named
 * by its kind and its id, so two rows that share an id are two names:
 *   `step:<chapter id>/<step id>`        a walkthrough step with a `done`
 *   `mission:<id>`                       a mission or side quest
 *   `mission-step:<mission id>/<step id>`
 *   `chest:<set id>`                     a chest list (a set with a `collectedBy`, or one read from a runtime file)
 *   `ref:<section id>/<entry id>`        a Ref entry with a `done`; the item guide's section id is `itemGuide`
 * That test loops over this list, so a name here is a mark it really checked; `marks-held.test.ts`
 * fails on every mark of a listed pack that is not named.
 */
export const HELD_MARKS: Record<string, readonly string[]> = {};

/*
 * The standing lists live here, in the repo's own file, so a sync that brings `caveats.test.ts` and
 * `marks-held.test.ts` up to date never touches them. Each only shrinks: a new repo's is empty and a
 * game or pack is never added to it; one on it that now passes, or is gone, fails its test until it is
 * taken off. Put an id on its own line between the brackets.
 */

/* by game id (`support.json`'s `gameId`): games whose README has no `## Caveats` and no line saying all was seen */
export const GAMES_WITHOUT_CAVEATS: readonly string[] = [
    // 'a-game-id',
];

/* by pack id: older games' packs that hold no marks against their scripts yet */
export const MARKS_NOT_HELD_YET: readonly string[] = [
    // 'a-pack-id',
];
