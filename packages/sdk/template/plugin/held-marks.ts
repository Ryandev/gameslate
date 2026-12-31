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
