import type { PluginManifest } from '@mabelguide/sdk';
import type { PluginModule } from '@mabelguide/sdk/plugin';
import type { PluginSandbox } from '@mabelguide/sdk/host';

/* One open sandbox of the daemon's opener, and who still needs it (engine-opener.ts). */

export interface Live {
    readonly sandbox: Pick<PluginSandbox, 'dispose'>;
    readonly module: PluginModule;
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

export class Entry {
    state: 'open' | 'closing' = 'open';
    sessions = 0;
    holds = 0;
    /* calls running in it now: a close waits for them (PLUGINLOAD-12) */
    busy = 0;
    closeWanted = false;
    /* reloaded or removed: closes as soon as nothing needs it, not after the wait */
    retired = false;
    cancelTimer: (() => void) | null = null;
    live: Live | null;
    readonly finished: Promise<void>;
    finish: () => void = () => undefined;
    readonly manifest: PluginManifest;
    readonly key: string;
    readonly loadSandbox: object;
    private readonly readers: () => number;

    constructor(init: EntryInit) {
        this.manifest = init.manifest;
        this.key = init.key;
        this.loadSandbox = init.loadSandbox;
        this.readers = init.readers;
        this.live = init.live;
        this.finished = new Promise<void>(resolve => {
            this.finish = resolve;
        });
    }

    get needed(): boolean {
        return this.sessions > 0 || this.holds > 0 || this.readers() > 0;
    }
}
