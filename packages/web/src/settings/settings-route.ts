/* Where Settings is: its home list or one page, in the address bar's `#` (SETTINGS-158). */

/** Every page Settings has, in the order the home list shows them; the one closed list a `#`
 * address is read against. */
export const SETTINGS_PAGES = [
    'needs',
    'connection',
    'games',
    'plugins',
    'permissions',
    'share',
    'spoilers',
    'ai',
    'tabs',
    'help',
    'reading',
    'storage',
    'updates',
    'report',
    'about',
] as const;

export type SettingsPageId = (typeof SETTINGS_PAGES)[number];

/** The home list is no page. */
export type SettingsPlace = SettingsPageId | null;

const PREFIX = '#settings/';

const isPageId = (v: string): v is SettingsPageId => SETTINGS_PAGES.some(id => id === v);

/** The page a location hash names; null (the home list) for anything else, an unknown page included. */
export function placeFromHash(hash: string): SettingsPlace {
    if (!hash.startsWith(PREFIX)) return null;
    if (pluginPlaceFromHash(hash) !== null) return 'plugins';
    if (gamePlaceFromHash(hash) !== null || systemPlaceFromHash(hash) !== null) return 'games';
    if (permissionGameFromHash(hash) !== null) return 'permissions';
    if (shareStepFromHash(hash) !== null) return 'share';
    if (helpQuestionFromHash(hash) !== null) return 'help';
    const id = hash.slice(PREFIX.length);
    return isPageId(id) ? id : null;
}

/** A plugin's page under Plugins (SETTINGS-313), or its credits. */
export interface PluginPlace {
    id: string;
    credits: boolean;
}

/* a plugin id is plain characters: nothing here can be a path or markup */
const PLUGIN_ID = /^[a-z0-9][a-z0-9._-]*$/i;
export const PLUGINS_PREFIX = `${PREFIX}plugins/`;

/** The plugin a hash names (`#settings/plugins/<id>` or `…/<id>/credits`), or null. The id is
 * only ever compared with the PC's list, never used to build a path or HTML. */
export function pluginPlaceFromHash(hash: string): PluginPlace | null {
    if (!hash.startsWith(PLUGINS_PREFIX)) return null;
    const [id, more, ...rest] = hash.slice(PLUGINS_PREFIX.length).split('/');
    if (id === undefined || !PLUGIN_ID.test(id) || id === '.' || id === '..') return null;
    if (rest.length > 0 || (more !== undefined && more !== 'credits')) return null;
    return { id, credits: more === 'credits' };
}

export const GAMES_PREFIX = `${PREFIX}games/`;

/** The game a hash names (`#settings/games/<id>`), or null. Like a plugin's id, it is only ever
 * compared with the PC's list, never used to build a path or HTML (SETTINGS-374). */
export function gamePlaceFromHash(hash: string): string | null {
    if (!hash.startsWith(GAMES_PREFIX)) return null;
    const id = hash.slice(GAMES_PREFIX.length);
    return PLUGIN_ID.test(id) && id !== '.' && id !== '..' ? id : null;
}

export const GAMES_SYSTEM_PREFIX = `${GAMES_PREFIX}system/`;

/** The system (a plugin's id) a hash names (`#settings/games/system/<id>`), or null. Only ever
 * compared with the PC's list (SETTINGS-441). */
export function systemPlaceFromHash(hash: string): string | null {
    if (!hash.startsWith(GAMES_SYSTEM_PREFIX)) return null;
    const id = hash.slice(GAMES_SYSTEM_PREFIX.length);
    return PLUGIN_ID.test(id) && id !== '.' && id !== '..' ? id : null;
}

export const PERMISSIONS_PREFIX = `${PREFIX}permissions/`;

/** The game a Permissions address names (`#settings/permissions/<game id>`), or null. Like a
 * plugin's id it is only ever compared with the PC's list (SETTINGS-392). */
export function permissionGameFromHash(hash: string): string | null {
    if (!hash.startsWith(PERMISSIONS_PREFIX)) return null;
    const id = hash.slice(PERMISSIONS_PREFIX.length);
    return PLUGIN_ID.test(id) && id !== '.' && id !== '..' ? id : null;
}

/** The pages under Share with another device: Add a device (PAIRING-141), and Help opened from its
 * i (SETTINGS-846). */
const SHARE_STEPS = ['add', 'help'] as const;
export type ShareStep = (typeof SHARE_STEPS)[number];
const SHARE_PREFIX = `${PREFIX}share/`;

/** The page under Share a hash names (`#settings/share/add`, `…/help`), or null. */
export function shareStepFromHash(hash: string): ShareStep | null {
    return SHARE_STEPS.find(step => hash === `${SHARE_PREFIX}${step}`) ?? null;
}

/** The hash of a page under Share, or Share's own for null. */
export const hashOfShareStep = (step: ShareStep | null): string =>
    step === null ? `${PREFIX}share` : `${SHARE_PREFIX}${step}`;

/** The questions of Help that something in the app leads to, each with an address that opens it
 * (SETTINGS-901). */
const HELP_QUESTIONS = ['set-up', 'no-show'] as const;
export type HelpQuestionId = (typeof HELP_QUESTIONS)[number];
const HELP_PREFIX = `${PREFIX}help/`;

/** The question of Help a hash names (`#settings/help/set-up`), or null. */
export function helpQuestionFromHash(hash: string): HelpQuestionId | null {
    return HELP_QUESTIONS.find(id => hash === hashOfHelpQuestion(id)) ?? null;
}

/** The hash that opens Help at a question. */
export const hashOfHelpQuestion = (id: HelpQuestionId): string => `${HELP_PREFIX}${id}`;

/** Whether an address is already the one `place` is shown at, so it is not rewritten: a
 * plugin's page, a game's or a system's under Games, a game's under Permissions, a page under
 * Share or a question of Help is its own address under its list. */
export const isCanonicalHash = (hash: string, place: SettingsPlace): boolean =>
    hash === hashOfPlace(place) ||
    (place === 'plugins' && pluginPlaceFromHash(hash) !== null) ||
    (place === 'games' &&
        (gamePlaceFromHash(hash) !== null || systemPlaceFromHash(hash) !== null)) ||
    (place === 'permissions' && permissionGameFromHash(hash) !== null) ||
    (place === 'share' && shareStepFromHash(hash) !== null) ||
    (place === 'help' && helpQuestionFromHash(hash) !== null);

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
