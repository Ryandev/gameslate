/* Where Settings is: its home list or one page, in the address bar's `#` (SETTINGS-158). */

/** Every page Settings has, in the order the home list shows them; the one closed list a `#`
 * address is read against. */
export const SETTINGS_PAGES = [
    'needs',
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
