/*
 * By pack id, the ids of the marks the game's own disc or cartridge test holds against its scripts
 * (a step's or mission's id, a mission step as `<mission id>/<step id>`, a chest list's set id, a Ref
 * entry's id). That test loops over this list, so a name here is a mark it really checked;
 * `marks-held.test.ts` fails on every mark of a listed pack that is not named.
 */
export const HELD_MARKS: Record<string, readonly string[]> = {};
