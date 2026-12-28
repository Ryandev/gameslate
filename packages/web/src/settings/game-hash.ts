import { GAMES_PREFIX, GAMES_SYSTEM_PREFIX, hashOfPlace } from './settings-route.js';

/** The hash of a game's page; `#settings/games` for none (SETTINGS-370, 374). */
export const hashOfGamePlace = (id: string | null): string =>
    id === null ? hashOfPlace('games') : `${GAMES_PREFIX}${id}`;

/** The hash of a system's games, named by its plugin's id (SETTINGS-441). */
export const hashOfSystemPlace = (pluginId: string): string => `${GAMES_SYSTEM_PREFIX}${pluginId}`;
