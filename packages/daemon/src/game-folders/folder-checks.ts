import type { PluginManifest, ReadPlace } from '@gameslate/sdk';
import {
    existingOfGame,
    gameFolderChoices,
    inputLocationFor,
    placesOfGame,
    type Owner,
} from './agreed-folders.js';
import { askedOnce, diskOnce } from './folder-disk.js';
import type { PcGameFolders } from './game-folders.js';
import { readableInputs } from './input-folders.js';

/*
 * What looking at a game's folders on the disk finds (docs/specs/settings.md, SETTINGS-642 to 644).
 * The list of plugins keeps it for a short while (plugins/listing-looks.ts); everything else looks
 * each time.
 *
 * Only what the disk says is here. Whether the player blocked a game or a folder is read when
 * each answer is made, so a block (or an allow) shows at once and a blocked folder is never
 * the one a build would use (PRINCIPLES, "We ask first").
 */

type Game = PluginManifest['games'][number];

/** What the disk says about one game's folders, as a person at a given device is told. */
export interface FolderChecked {
    choices: ReturnType<typeof gameFolderChoices>;
    /** the offered folders a build could read all the maps from, as the disk holds them, in the
     * order they are offered; the ones the player blocked are not taken out here */
    buildable: string[];
    /** every folder the game's maps are built from, and whether each is there (FIRSTRUN-95) */
    places: ReadPlace[];
}

/** One look at a game's folders. A folder the player agreed to is named by an id the manifest
 * doesn't have (GAMEDIR-08); one that builds only some of the maps builds none of the rest and
 * would record the game as built (MAP-88). */
export function lookAtFolders(game: Game, pc: PcGameFolders, owner: Owner): FolderChecked {
    const choices = gameFolderChoices(game, pc, owner);
    const buildable = choices.sources.flatMap(s => {
        const location = inputLocationFor(game, s.folder, pc, owner.pluginId);
        if (!location || location.partial === true) return [];
        const readable = readableInputs(s.folder, location, pc);
        return typeof readable !== 'string' && readable.inputs.length > 0 ? [s.folder] : [];
    });
    const places = placesOfGame(game, pc, owner).map(place => {
        if (place.here !== true || choices.sources.some(s => s.folder === place.folder))
            return place;
        return { ...place, unused: whyUnused(game, place.folder, pc) };
    });
    return { choices, buildable, places };
}

/* why a folder that is here is not among those offered (FILES-39) */
function whyUnused(game: Game, folder: string, pc: PcGameFolders): 'empty' | 'other' {
    const locations = game.inputs.filter(i => i.folders.includes(folder));
    /* an agreed folder has no location: why it isn't offered is said beside it (GAMEDIR-10) */
    if (locations.length === 0) return 'other';
    const looks = locations.map(location => readableInputs(folder, location, pc));
    return looks.every(l => typeof l !== 'string' && l.inputs.length === 0) ? 'empty' : 'other';
}

/** What one request asks of the folder checks: kept or looked at. */
export interface FolderChecksAt {
    of(game: Game, owner: Owner): FolderChecked;
    /** the game's folders that are there, for a game that is not looked at in full (a hidden
     * plugin's, one with no map builder): a look per folder, not the whole look */
    existing(game: Game, owner: Owner): string[];
}

/** Looks every time: for a caller whose answer must be what the disk holds now (a build's start). */
export const lookEveryTime = (pc: PcGameFolders): FolderChecksAt => ({
    of: (game, owner) => lookAtFolders(game, pc, owner),
    existing: game => existingOfGame(game, pc),
});

/** The PC's folders as one look at the disk sees them: each path followed, each folder listed and
 * each file asked about once, however many games and rules ask. Only for one answer that is made in
 * one go; whatever decides something later asks the disk afresh. */
export const seenOnce = (pc: PcGameFolders): PcGameFolders => ({
    ...pc,
    disk: diskOnce(pc.disk),
    host: {
        ...pc.host,
        realFolder: askedOnce(folder => pc.host.realFolder(folder)),
        list: askedOnce(folder => pc.host.list(folder)),
    },
});
