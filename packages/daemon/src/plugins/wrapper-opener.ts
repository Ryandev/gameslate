import { isPluginByGame } from '@mabelguide/sdk';
import { EnginePluginOpener, type EngineOpenerDeps } from './engine-opener.js';
import { LoadedPluginOpener, type OpenResult, type PluginOpener } from './plugin-opener.js';

/**
 * The opener of a launch wrapper's process, which runs beside one game: a plugin of one file is opened
 * as the daemon opens it, in an engine made then (PLUGINLOAD-14). A plugin by game is opened by the
 * load's own games, whose refusal of a changed file is what has the wrapper read an update
 * (GAMECODE-13).
 */
export class WrapperOpener implements PluginOpener {
    readonly engines: EnginePluginOpener;
    private readonly games: LoadedPluginOpener;

    constructor(private readonly deps: EngineOpenerDeps) {
        this.engines = new EnginePluginOpener(deps);
        this.games = new LoadedPluginOpener(deps.loaded);
    }

    open(pluginId: string, gameId?: string): Promise<OpenResult> {
        const plugin = this.deps.loaded().plugins.find(p => p.manifest.id === pluginId);
        return plugin && isPluginByGame(plugin.manifest)
            ? this.games.open(pluginId)
            : this.engines.open(pluginId, gameId);
    }

    holdWhileRead(pluginId: string, gameId?: string): () => void {
        return this.engines.holdWhileRead(pluginId, gameId);
    }
}
