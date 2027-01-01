/*
 * Settings → Storage (docs/specs/settings.md, SETTINGS-410 to 414): how much disk space Mabel
 * uses on the PC, and each game's built maps. Sizes and game ids only: never a path, a file name
 * or text a plugin wrote.
 */

/** A game id as the PC lists it: plain characters, so nothing in it can be a path or markup. */
export const STORAGE_GAME_ID = /^[a-z0-9][a-z0-9._-]*$/i;

/** More games than any install holds: a bound on what the page will draw from one answer. */
export const MAX_STORAGE_GAMES = 1000;
