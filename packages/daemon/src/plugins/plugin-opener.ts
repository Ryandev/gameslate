import { guardNotNull, type Failure, type GamePack, type Success } from '@mabelguide/sdk';
import type { GameMemory, PluginSession, SwitchedOff } from '@mabelguide/sdk/plugin';
import type { LoadedPlugins } from './loader.js';

/* The one door to a plugin's code (PLUGINLOAD-04). A reader that found a game running asks it, and
 * a page never does (PLUGINLOAD-05, 19). `LoadedPluginOpener` hands back the sandbox the load made
 * (the wrapper's process, tests); `EnginePluginOpener` (engine-opener.ts) makes an engine for each
 * open and frees it after (docs/specs/plugin-loading.md). */

export type OpenedPlugin = {
    readonly pluginId: string;
    /** keeps the plugin open for something that makes no session here (a wrapped game, whose
     * session lives in the launch wrapper); the returned call lets go, once */
    hold(): () => void;
};

/** Why a plugin could not be opened, in the core's words and never the plugin's:
 * `not-loaded`: no loaded plugin has that id (a reload took it away, or it was never there);
 * `switched-off`: it broke a limit and may not have a fresh runtime yet (PLUGINLOAD-21);
 * `failed`: its files or its `describe` are not what the load checked, or it would not start
 * (PLUGINLOAD-23), and a start that just failed is not tried again at once. */
export type OpenResult =
    | Success<'opened', OpenedPlugin>
    | Failure<'not-loaded'>
    | Failure<'switched-off'>
    | Failure<'failed'>;

export interface PluginOpener {
    /** a plugin by game is opened for one game, each in an engine of its own (GAMECODE-19) */
    open(pluginId: string, gameId?: string): Promise<OpenResult>;
    /** keeps the plugin for a game that is being read, whether it is open now or not: one that isn't is
     * opened again when its views are asked; the returned call lets go, once */
    holdWhileRead(pluginId: string, gameId?: string): () => void;
}

/** A game's views were asked of a plugin that isn't open: no game of it is being read, or an open is
 * under way. Nothing is wrong, and there are no views until it is (PLUGINLOAD-06). */
export class PluginNotOpen extends Error {}

/** The sessions of an opened plugin, which a loaded source's `createSession` is routed through
 * once a daemon opens plugins itself (the loader's `route`). */
export interface SessionRoute {
    createSession(
        which: { pluginId: string; gameId: string },
        memory: GameMemory,
    ): PluginSession | null;
    /** runs `run` on the game's pack in the plugin's open sandbox, or throws `PluginNotOpen`: a page
     * that asks for views opens nothing (PLUGINLOAD-05) */
    withPack<T>(which: { pluginId: string; gameId: string }, run: (pack: GamePack) => T): T;
    switchedOff(pluginId: string, gameId?: string): SwitchedOff | null;
    /** keeps the plugin's engine open for as long as a reader's session on it lives, whether or not
     * the plugin has a session at that moment (PLUGINLOAD-12); the returned call lets go, once */
    holdWhileRead(pluginId: string, gameId?: string): () => void;
}

/** A route made before the opener it ends in: the loader runs before the daemon's readers exist. */
export class SessionDoor implements SessionRoute {
    private target: SessionRoute | null = null;

    bind(target: SessionRoute): void {
        this.target = target;
    }

    createSession(
        which: { pluginId: string; gameId: string },
        memory: GameMemory,
    ): PluginSession | null {
        return this.bound(which.pluginId).createSession(which, memory);
    }

    withPack<T>(which: { pluginId: string; gameId: string }, run: (pack: GamePack) => T): T {
        return this.bound(which.pluginId).withPack(which, run);
    }

    switchedOff(pluginId: string, gameId?: string): SwitchedOff | null {
        return this.bound(pluginId).switchedOff(pluginId, gameId);
    }

    holdWhileRead(pluginId: string, gameId?: string): () => void {
        return this.bound(pluginId).holdWhileRead(pluginId, gameId);
    }

    private bound(pluginId: string): SessionRoute {
        guardNotNull(
            this.target,
            `${pluginId}: a session was asked for before plugins could be opened`,
        );
        return this.target;
    }
}

const NOTHING_HELD = () => undefined;

/** The opener of the wrapper's process: the plugin's sandbox is the one the load made. `opens`
 * counts the asks. */
export class LoadedPluginOpener implements PluginOpener {
    private asked = 0;

    constructor(private readonly loaded: () => Pick<LoadedPlugins, 'sandboxes'>) {}

    /** How many times a reader or the daemon asked for a plugin to be opened (PLUGINLOAD-05). */
    get opens(): number {
        return this.asked;
    }

    open(pluginId: string): Promise<OpenResult> {
        this.asked++;
        if (!this.loaded().sandboxes.has(pluginId))
            return Promise.resolve({ success: false, kind: 'not-loaded' });
        return Promise.resolve({
            success: true,
            kind: 'opened',
            value: { pluginId, hold: () => NOTHING_HELD },
        });
    }

    holdWhileRead(): () => void {
        return NOTHING_HELD;
    }
}
