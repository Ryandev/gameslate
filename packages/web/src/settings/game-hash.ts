import { GAMES_PREFIX, hashOfPlace } from './settings-route.js';

/** The hash of a game's page; `#settings/games` for none (SETTINGS-370, 374). */
export const hashOfGamePlace = (id: string | null): string =>
    id === null ? hashOfPlace('games') : `${GAMES_PREFIX}${id}`;
