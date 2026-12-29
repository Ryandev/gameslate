import type { MapsBuilt } from '@gameslate/sdk';

/* What the Delete popup says (SETTINGS-697, 698): the sentences, apart from the popup that shows them. */

export const DELETE_STAYS = 'Your game’s files and saves, and your notes and pins.';
const BUILD_AGAIN =
    'Build makes the maps again. GameSlate won’t build them by itself while you play, until its plugin is updated.';

/** What the popup says when the maps went but some files couldn't be removed yet (SETTINGS-722). */
export const LEFTOVER_SAYS =
    'The maps are gone, but some files couldn’t be removed yet. GameSlate removes them when it next starts.';

/** Why the maps can't be built again, for a leftover whose plugin isn't installed or is hidden. */
export const PLUGIN_GONE = 'Its plugin isn’t installed or is hidden.';

/** What goes: the maps and the space they free, as Storage's row says it (null: not known). */
export const goesOf = (size: string | null): string =>
    `Its built maps, freeing ${size ?? 'the space they take'}.`;

/** What the popup says under what goes and stays: that Build makes them again, or why it can't. */
export function rebuildWords(why: string | null): string {
    return why === null
        ? BUILD_AGAIN
        : `${why} GameSlate can’t build them again until that changes.`;
}

/** Whether a game's page offers Delete: maps built, a stopped build's parts there (`someBuilt`), or the PC can't tell and they may be there. */
export const mayDelete = (maps: MapsBuilt, button: string | null): boolean =>
    (maps.state !== 'none' || maps.someBuilt === true) && button !== 'Stop';

/** Why a game's maps can't be built again now, or null when Build would: the page's own headline
 * when there is no button, else that no installed plugin can build them. */
export function cannotRebuildWhy(
    maps: MapsBuilt,
    page: { button: string | null; headline: string },
): string | null {
    if (page.button === null) return `${page.headline}.`;
    if (maps.state !== 'none' && maps.code?.state === 'unbuildable')
        return 'No installed plugin can build them.';
    return null;
}
