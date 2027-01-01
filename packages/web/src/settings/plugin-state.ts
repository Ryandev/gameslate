import type { PluginView } from '@mabelguide/sdk';

/* A plugin's state in one word (SETTINGS-312), told from what the PC sends and nothing else. */

export interface PluginState {
    word: string;
    /** waiting on the player: the only thing drawn amber */
    waiting: boolean;
}

/** What a manifest names, or that it names none (Blasphemous, Dreamcast, GameCube, PS3, Xbox 360). */
export const authorLine = (p: PluginView): string => p.author ?? 'Author not given';

/** Whether the game being played is one this plugin provides (SETTINGS-322). */
export const playsGame = (p: PluginView, gameId: string | null | undefined): boolean =>
    gameId != null && p.games.some(g => g.id === gameId);

/** By name, the plugin of the game being played first. */
export const playingFirst = (
    plugins: readonly PluginView[],
    gameId: string | null | undefined,
): PluginView[] =>
    [...plugins].sort(
        (a, b) =>
            Number(playsGame(b, gameId)) - Number(playsGame(a, gameId)) ||
            a.name.localeCompare(b.name),
    );

/** One state, and when it holds. */
const STATES: readonly [(p: PluginView) => boolean, PluginState][] = [
    [wantsMore, { word: 'Update wants a new permission', waiting: true }],
    [hasUpdate, { word: 'Update ready', waiting: false }],
    [p => p.updateNotices.length > 0, { word: 'Needs an update', waiting: false }],
    [p => p.untested, { word: 'Not tested with this version', waiting: false }],
    [p => Boolean(p.installed?.checkError), { word: 'Not checked', waiting: false }],
    [p => p.installed === null, { word: 'Built in', waiting: false }],
    [p => p.installed?.updates === false, { word: 'No updates: added from a zip', waiting: false }],
];

/* the core's newer pin, unless the PC says it can't be installed yet: such an update is never
 * ready and never waits on the player (the ticket: never in "Needs you") */
export const installablePin = (p: PluginView) =>
    p.installed?.index && p.installed.index.blocked === null ? p.installed.index : null;

export function wantsMore(p: PluginView): boolean {
    return (
        (p.installed?.update?.wants.length ?? 0) > 0 || (installablePin(p)?.wants.length ?? 0) > 0
    );
}

export function hasUpdate(p: PluginView): boolean {
    return (p.installed?.update ?? null) !== null || installablePin(p) !== null;
}

/** The first state that holds, else up to date. */
export function stateOf(p: PluginView): PluginState {
    return STATES.find(([holds]) => holds(p))?.[1] ?? { word: 'Up to date', waiting: false };
}
