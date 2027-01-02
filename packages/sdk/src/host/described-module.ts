import type { GamePack } from '../index.js';
import type { GamePlugin, PluginModule } from '../plugin/index.js';
import { factsOf, parseDescribed } from './described-text.js';

/*
 * A plugin's packs and sources from what its `describe` said (as text), with no sandbox behind them: the
 * plugin was opened on another thread, which answered with this text, and the core runs the plugin's
 * code only through its opener (PLUGINLOAD-14). Every function that would call into the code refuses, so
 * a caller that forgot to route one hears of it. The text is read again here, with the same limits and
 * schemas as where the code ran.
 */

const runsInTheOpener = (what: string) => (): never => {
    throw new Error(`${what} runs through the plugin's opener, not where it was described`);
};

export function describedModule(text: string): PluginModule {
    const description = parseDescribed(text);
    return {
        id: description.id,
        sources: factsOf(description).map((facts): GamePlugin => ({
            ...facts,
            createSession: runsInTheOpener('a session'),
            switchedOff: runsInTheOpener('a switch-off check'),
        })),
        packs: description.packs.map((data): GamePack => ({
            ...data,
            describeState: runsInTheOpener('a pack view'),
            ui: {
                statusStrip: runsInTheOpener('a status strip'),
                timelines: runsInTheOpener('a timeline'),
            },
        })),
    };
}
