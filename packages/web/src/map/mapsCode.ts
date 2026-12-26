import type { MapsBuilder, MapsBuilt, MapsBuiltResponse } from '@gameslate/sdk';

/*
 * What the player hears when a game's maps were built by other asset code than its installed
 * plugin's (SETTINGS-45 in the cog, MAP-17 on the Map): the version that built them, in words,
 * and that a rebuild brings them up to date. The daemon compares the code by its hash.
 */

/** The Map's line when the PC didn't say which version built the maps. */
export const MAPS_BUILDER_UNLOADED =
    "Can't tell which version built this game's maps until the PC answers.";
/** The Map's line when the build record can't be read (the cog shows its reason). */
export const MAPS_BUILDER_UNREADABLE =
    "Can't tell which version built this game's maps: rebuild them in the cog (⚙).";

/** The sentence for a rebuild that failed: the cog's (SETTINGS-140) and the Map's (MAP-455). */
export const LAST_BUILD_FAILED = 'The last build failed.';

/* "Plugin A 1.0.0, not the installed 1.1.0"; the installed plugin is named too when
 * another plugin built them */
function versionsInWords(builtWith: MapsBuilder, installed: MapsBuilder): string {
    const now =
        builtWith.pluginId === installed.pluginId
            ? installed.version
            : `${installed.name} ${installed.version}`;
    return `${builtWith.name} ${builtWith.version}, not the installed ${now}`;
}

/* the code of maps that exist; null when none are built or the record can't be read */
const codeOf = (maps: MapsBuilt) => (maps.state === 'none' ? null : maps.code);

/** Whether other asset code than the installed plugin's built the maps. */
export const mapsAreOlder = (maps: MapsBuilt): boolean => codeOf(maps)?.state === 'older';

/** The installed plugin whose code is newer than what built the maps (so a rebuild brings them
 * up to date), or null: current, none built, no code to rebuild with, or the record unreadable. */
export function olderMapsPlugin({ plugin, maps }: MapsBuiltResponse): string | null {
    return mapsAreOlder(maps) ? plugin.pluginId : null;
}

/** The installed plugin's version, when its code is newer than what built the maps (the same
 * test as `olderMapsPlugin`); what a dismissed rebuild toast is remembered against (SHELL-55). */
export function olderMapsVersion({ plugin, maps }: MapsBuiltResponse): string | null {
    return mapsAreOlder(maps) ? plugin.version : null;
}

/** The line under a game in the cog when other asset code built its maps, or null. Maps the
 * installed plugin can't rebuild get none: its games without asset code have no row there. */
export function olderMapsNote(maps: MapsBuilt, installed: MapsBuilder): string | null {
    const code = codeOf(maps);
    if (code?.state !== 'older') return null;
    return code.builtWith
        ? `Maps built with ${versionsInWords(code.builtWith, installed)}: rebuild to update them.`
        : 'Built with an older version: rebuild to get the latest maps.';
}

/** The Map's line for the game shown: other asset code built its maps, or the PC can't say
 * which did; null when they're current or none are built. */
export function olderMapsProblem({ plugin, maps }: MapsBuiltResponse): string | null {
    if (maps.state === 'none') return null;
    const { code } = maps;
    if (code === null) return MAPS_BUILDER_UNREADABLE;
    switch (code.state) {
        case 'current':
            return null;
        case 'unbuildable':
            return `This game's maps were built with ${code.builtWith ? `${code.builtWith.name} ${code.builtWith.version}` : 'an older version'}; the installed ${plugin.name} ${plugin.version} can't rebuild them.`;
        case 'older':
            return olderOnMap(code.builtWith, plugin) + failedSuffix(maps);
    }
}

/** The cog's sentence after the line, when the PC says the last build failed (MAP-455). */
function failedSuffix(maps: MapsBuilt): string {
    return maps.state === 'built' && maps.lastBuildFailed === true ? ` ${LAST_BUILD_FAILED}` : '';
}

function olderOnMap(builtWith: MapsBuilder | null, plugin: MapsBuilder): string {
    return builtWith
        ? `This game's maps were built with ${versionsInWords(builtWith, plugin)}: rebuild them in the cog (⚙) to update them.`
        : "This game's maps were built with an older version: rebuild them in the cog (⚙) to get the latest maps.";
}
