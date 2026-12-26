/* Where Settings is: its home list or one page, in the address bar's `#` (SETTINGS-150). */

/** Every page Settings has, in the order the home list shows them; the one closed list a `#`
 * address is read against. */
export const SETTINGS_PAGES = [
    'connection',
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
    return isPageId(id) ? id : null;
}

/** The hash that opens `place`: `#settings` for the home list. */
export const hashOfPlace = (place: SettingsPlace): string =>
    place === null ? '#settings' : `${PREFIX}${place}`;

/** Whether a hash is one of Settings' own, so leaving Settings can take it off the address. */
export const isSettingsHash = (hash: string): boolean =>
    hash === '#settings' || hash.startsWith(PREFIX);
