import type { PluginsResponse } from '@gameslate/sdk';
import { agreedLines } from '../game-folders/agreed-folders.js';
import type { FolderChecksAt } from '../game-folders/folder-checks.js';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import { blocksSummary, readingEntries } from '../attach/reading-view.js';
import type { PluginControl } from './control.js';
import { SWITCHES_UNUSABLE } from './settings.js';

/* Where the installer's chosen plugins stand, in one word (PLUGINS-95): any not installed yet whose last
 * try has not failed is on its way; else any left is a failure; none wanted is null. */
function chosenState(wanted: Record<string, { reason: string | null }>): PluginsResponse['chosen'] {
    const left = Object.values(wanted);
    if (left.some(entry => entry.reason === null)) return 'coming';
    return left.length > 0 ? 'failed' : null;
}

/** The whole answer of GET /api/plugins, for the folders `pc` names and the folder checks
 * `checks` keeps (SETTINGS-642). */
export function pluginsListing(
    control: PluginControl,
    at: { pc: PcGameFolders; checks: FolderChecksAt; paired: boolean },
): PluginsResponse {
    const { opts } = control;
    const { pc, checks, paired } = at;
    const loaded = control.loadedPlugins();
    return {
        plugins: control.list(pc, paired, checks),
        foldersError: pc.buildFoldersProblem,
        job: control.currentJob(),
        known: opts.install?.installer.knownList() ?? [],
        hidden: loaded.hidden.map(({ manifest: m }) => ({
            id: m.id,
            name: m.name,
            version: m.version,
            files: agreedLines(opts.fileGrants.view(m), m, pc, {
                paired,
                existingOf: game => checks.existing(game, { pluginId: m.id, paired }),
            }),
        })),
        refused: loaded.refused,
        chosen: chosenState(opts.install?.installer.wanted() ?? {}),
        installError: opts.install?.installer.damaged ?? null,
        switchesProblem: opts.blocks.problem() === SWITCHES_UNUSABLE ? SWITCHES_UNUSABLE : null,
        blocks: blocksSummary(opts.blocks.now(), loaded, pc, checks),
        reading: readingEntries(opts.reading(), loaded),
    };
}
