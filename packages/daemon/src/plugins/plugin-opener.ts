import type { Failure, Success } from '@mabelguide/sdk';
import type { LoadedPlugins } from './loader.js';

/* The one door to a plugin's code (PLUGINLOAD-04). A reader that found a game running asks it, and
 * a page never does (PLUGINLOAD-05, 19). Today it hands back the sandbox the load made, so nothing
 * changes for a player; the engine for each open and the close are later steps of
 * docs/specs/plugin-loading.md. */

export type OpenedPlugin = { readonly pluginId: string };

/** `not-loaded`: no loaded plugin has that id (a reload took it away, or it was never there). */
export type OpenResult = Success<'opened', OpenedPlugin> | Failure<'not-loaded'>;

export interface PluginOpener {
    open(pluginId: string): Promise<OpenResult>;
}

/** The opener of today: the plugin's sandbox is the one the load made. `opens` counts the asks. */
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
        return Promise.resolve({ success: true, kind: 'opened', value: { pluginId } });
    }
}
