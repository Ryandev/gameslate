import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { PluginManifest } from '@mabelguide/sdk';
import type { PluginModule } from '@mabelguide/sdk/plugin';
import type { PluginSandbox } from '@mabelguide/sdk/host';

/* One open sandbox of the daemon's opener, and who still needs it (engine-opener.ts). */

export interface Live {
    readonly sandbox: Pick<PluginSandbox, 'dispose'>;
    readonly module: PluginModule;
    /** what its code runs in: once stopped halfway, nothing runs in it again */
    readonly engine: QuickJSWASMModule;
}

export interface EntryInit {
    manifest: PluginManifest;
    /** the game it holds, for a plugin by game */
    gameId: string | undefined;
    /** what it is kept by: the plugin's id, and the game's for a plugin by game */
    key: string;
    /** the load's own sandbox: a reload that replaces it replaces this one */
    loadSandbox: object;
    live: Live;
    /** readers' sessions on the plugin, which outlive a reload and an entry */
    readers: () => number;
}

/** The open game to close for a third: the one used longest ago that no reader or call holds (GAMECODE-19). */
export const usedLongestAgo = (open: Entry[]): Entry | undefined =>
    open.filter(e => !e.needed && e.busy === 0).sort((a, b) => a.usedAt - b.usedAt)[0];

export class Entry {
    state: 'open' | 'closing' = 'open';
    sessions = 0;
    /* calls running in it now: a close waits for them (PLUGINLOAD-12) */
    busy = 0;
    closeWanted = false;
    /* when it was last opened or asked for: the game used longest ago closes first (GAMECODE-19) */
    usedAt = 0;
    /* reloaded or removed: closes as soon as nothing needs it, not after the wait */
    retired = false;
    cancelTimer: (() => void) | null = null;
    live: Live | null;
    readonly finished: Promise<void>;
    finish: () => void = () => undefined;
    readonly manifest: PluginManifest;
    readonly key: string;
    readonly gameId: string | undefined;
    readonly loadSandbox: object;
    private readonly readers: () => number;

    constructor(init: EntryInit) {
        this.manifest = init.manifest;
        this.key = init.key;
        this.gameId = init.gameId;
        this.loadSandbox = init.loadSandbox;
        this.readers = init.readers;
        this.live = init.live;
        this.finished = new Promise<void>(resolve => {
            this.finish = resolve;
        });
    }

    get needed(): boolean {
        /* what reads its plugin reads the one opened in its place, but for the sessions still on this one */
        return this.sessions > 0 || (!this.retired && this.readers() > 0);
    }
}
