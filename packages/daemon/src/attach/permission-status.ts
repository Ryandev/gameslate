/*
 * A game's permission status, in one place (docs/specs/settings.md, SETTINGS-252 to 256, 265): the
 * four words and what each of the game's switches shows and can do. A pure function of what the
 * stores hold, so no screen works its own out and the words always match the switches.
 */

export type PermissionStatus = 'allowed' | 'partly-allowed' | 'blocked' | 'asks-first';

/** What the answers kept say of a game: none, an Allow, a Never, or an Allow for some builds and a
 * Never for others (`mixed`, as the answers list says it). */
export type AnswerKind = 'none' | 'allow' | 'never' | 'mixed';

/** Another game a folder is offered to: the page names it on the switch (SETTINGS-291). */
export interface SharingGame {
    gameId: string;
    /** the game's own title, as text */
    title: string;
}

export interface FolderSwitchInput {
    /** the folder as the cog offers it */
    folder: string;
    /** the folder is not blocked */
    on: boolean;
    /** the other games the same folder is offered to (a folder block is by folder) */
    sharedWith: readonly SharingGame[];
}

export interface PermissionInputs {
    /** why a file this depends on can't be used, in fixed words, or null (SETTINGS-265) */
    damaged: string | null;
    /** the main switch, "Let GameSlate read this game" */
    read: boolean;
    /** "Follow the game live" */
    live: boolean;
    folders: readonly FolderSwitchInput[];
    answer: AnswerKind;
    /** the Allow kept covers every build the game lists now (SETTINGS-255); moot with no Allow */
    coversAllBuilds: boolean;
    /** an update's pause waits for the player (SETTINGS-113) */
    paused: boolean;
}

export interface SwitchView {
    on: boolean;
    /** false while a file can't be used: the page may show it, not change it */
    usable: boolean;
}

export interface PermissionView {
    status: PermissionStatus;
    /** the fixed words for the banner, or null */
    problem: string | null;
    switches: {
        read: SwitchView;
        live: SwitchView;
        folders: (SwitchView & { folder: string; sharedWith: readonly SharingGame[] })[];
    };
}

/** The status of one game. Order matters and is the spec's: damage, then the main switch and a
 * Never, then nothing on, then a pause or no Allow (asks first), then Allowed against Partly. */
export function permissionStatus(input: PermissionInputs): PermissionView {
    const { damaged, read, live, folders, answer } = input;
    const usable = damaged === null;
    /* a game answered Never is read by nothing, so its main switch shows off: turning it on forgets
     * the Never (SETTINGS-259) */
    const readShown = usable && read && answer !== 'never';
    const switches: PermissionView['switches'] = {
        read: { on: readShown, usable },
        live: { on: usable && live, usable },
        folders: folders.map(f => ({
            folder: f.folder,
            sharedWith: f.sharedWith,
            on: usable && f.on,
            usable,
        })),
    };
    return { status: statusOf(input, readShown), problem: damaged, switches };
}

function statusOf(input: PermissionInputs, readShown: boolean): PermissionStatus {
    const { damaged, live, folders, answer, paused, coversAllBuilds } = input;
    if (damaged !== null || !readShown) return 'blocked';
    const folderOn = folders.some(f => f.on);
    if (!live && !folderOn) return 'blocked';
    if (paused || answer === 'none') return 'asks-first';
    if (answer === 'allow' && coversAllBuilds && live && folders.every(f => f.on)) return 'allowed';
    return 'partly-allowed';
}
