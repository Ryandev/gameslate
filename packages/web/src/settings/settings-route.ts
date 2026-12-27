/* Where Settings is: its home list or one page, in the address bar's `#` (SETTINGS-158). */

/** Every page Settings has, in the order the home list shows them; the one closed list a `#`
 * address is read against. */
export const SETTINGS_PAGES = [
    'connection',
    'games',
    'plugins',
    'share',
    'screen',
    'spoilers',
    'ai',
    'reading',
    'updates',
    'about',
    'uninstall',
] as const;

export type SettingsPageId = (typeof SETTINGS_PAGES)[number];

/** The home list is no page. */
export type SettingsPlace = SettingsPageId | null;

const PREFIX = '#settings/';

const isPageId = (v: string): v is SettingsPageId => SETTINGS_PAGES.some(id => id === v);

/** The page a location hash names; null (the home list) for anything else, an unknown page included. */
export function placeFromHash(hash: string): SettingsPlace {
    if (!hash.startsWith(PREFIX)) return null;
    const id = hash.slice(PREFIX.length);
    if (id.startsWith(GAME_PREFIX)) return 'games';
    return isPageId(id) ? id : null;
}

const GAME_PREFIX = 'games/';
const GAME_ID_MAX = 200;

/** The hash that opens one game's page under Games (SETTINGS-220). */
export const hashOfGame = (gameId: string): string =>
    `${PREFIX}${GAME_PREFIX}${encodeURIComponent(gameId)}`;

/** The game id a hash names, or null: only ever compared with the games the PC lists, never used
 * to build a path or markup (SETTINGS-220, 234). */
export function gameIdFromHash(hash: string): string | null {
    const start = `${PREFIX}${GAME_PREFIX}`;
    if (!hash.startsWith(start)) return null;
    const raw = hash.slice(start.length);
    if (raw === '' || raw.length > GAME_ID_MAX) return null;
    try {
        return decodeURIComponent(raw);
    } catch {
        /* Recovered: an address with a broken escape names no game, so Settings shows the Games list. */
        return null;
    }
}

/** The hash that opens `place`: `#settings` for the home list. */
export const hashOfPlace = (place: SettingsPlace): string =>
    place === null ? '#settings' : `${PREFIX}${place}`;

/** The hash of an address (`oldURL` or `newURL` of a hashchange): '' when it has none. */
export const hashOfUrl = (url: string): string => {
    const i = url.indexOf('#');
    return i < 0 ? '' : url.slice(i);
};

/** What a hashchange did to Settings' address (SETTINGS-158): it `opens` at a Settings address, it
 * `leaves` when a Settings address went to none (Back out of Settings), and anything else is
 * `other`: a pairing link, which another reader takes and the shell leaves alone. */
export function settingsChangeOf(ev: {
    oldURL: string;
    newURL: string;
}): 'opens' | 'leaves' | 'other' {
    const to = hashOfUrl(ev.newURL);
    if (isSettingsHash(to)) return 'opens';
    return isSettingsHash(hashOfUrl(ev.oldURL)) && to === '' ? 'leaves' : 'other';
}

/** Whether a hash is one of Settings' own, so leaving Settings can take it off the address. */
export const isSettingsHash = (hash: string): boolean =>
    hash === '#settings' || hash.startsWith(PREFIX);
