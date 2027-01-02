import path from 'node:path';
import { declaredFiles, type PluginManifest, type ReadPlace } from '@mabelguide/sdk';
import {
    gameFolderChoices,
    inputLocationFor,
    isFolder,
    placesOfGame,
    type Owner,
} from './agreed-folders.js';
import { askedOnce, diskOnce } from './folder-disk.js';
import { resolvedFolder, type PcGameFolders } from './game-folders.js';
import { judgeOffered, readableInputs, type ReadableInputs } from './input-folders.js';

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
    choices: Omit<ReturnType<typeof gameFolderChoices>, 'offerDir'>;
    /** the real folder of `choices.found`: never sent to a device (GAMEDIR-07) */
    offerDir: string | null;
    /** the offered folders a build could read all the maps from, as the disk holds them, in the
     * order they are offered; the ones the player blocked are not taken out here */
    buildable: string[];
    /** the offered folders holding files that build some of the maps and are of the same kind as the
     * ones that build them all (`hasWholeKind`), in the order they are offered (MAP-662) */
    someMaps: string[];
    /** the real folders the files of each offered folder are in, for the list to know when all of them
     * are switched off (FILES-43); none for a folder that holds none, or can't be read */
    readFrom: Array<[string, string[]]>;
    /** every folder the game's maps are built from, and whether each is there (FIRSTRUN-95) */
    places: ReadPlace[];
}

/** Whether a location marked `partial` takes only files that one building all of the game's maps takes
 * too (Freedoom's WADs beside Steam's): it builds maps, only fewer. One that takes other files (a ROM
 * "for icons") may build none. Only for a location that names its files (MAP-662). */
export function hasWholeKind(game: Game, location: Game['inputs'][number]): boolean {
    if (location.partial !== true || !location.files) return false;
    const files = declaredFiles(location);
    return game.inputs.some(
        whole =>
            whole.partial !== true &&
            whole.files !== undefined &&
            files.every(file => declaredFiles(whole).includes(file)),
    );
}

/** One look at a game's folders. A folder the player agreed to is named by an id the manifest
 * doesn't have (GAMEDIR-08); one that builds only some of the maps builds none of the rest and
 * would record the game as built (MAP-88). */
export function lookAtFolders(game: Game, pc: PcGameFolders, owner: Owner): FolderChecked {
    const { offerDir, ...choices } = gameFolderChoices(game, pc, owner);
    const held = choices.sources.map(({ folder }) => {
        const location = inputLocationFor(game, folder, pc, owner.pluginId);
        const readable = location ? readableInputs(folder, location, pc) : '';
        const dirs = typeof readable === 'string' ? [] : inputDirs(readable);
        const wholeKind = location !== undefined && hasWholeKind(game, location);
        return { folder, dirs, whole: location?.partial !== true, wholeKind };
    });
    const holding = held.filter(source => source.dirs.length > 0);
    const buildable = holding.filter(source => source.whole).map(source => source.folder);
    const someMaps = holding.filter(source => source.wholeKind).map(source => source.folder);
    const readFrom = held.map((h): [string, string[]] => [h.folder, h.dirs]);
    /* by where they lead: an offered folder may be listed under a second name (FILES-40) */
    const read = new Set(choices.sources.map(s => resolvedFolder(s.folder, pc)));
    const places = placesOfGame(game, pc, owner).map(place => {
        if (place.here === undefined || read.has(resolvedFolder(place.folder, pc))) return place;
        if (place.here) return { ...place, unused: whyUnused(game, place.folder, pc) };
        /* a subfolder that isn't here, in a folder that is refused, is not read when it appears */
        return place.sub !== null && isRefused(game, place.folder, pc)
            ? { ...place, unused: 'other' as const }
            : place;
    });
    return { choices, offerDir, buildable, someMaps, readFrom, places };
}

/* the real folders a folder's files are in */
const inputDirs = (read: ReadableInputs): string[] => [
    ...new Set(read.inputs.map(f => path.dirname(f)).map(d => read.checkedDirs[d] ?? d)),
];

/* whether a folder that is on the PC is one nothing may be read from, whatever it holds */
function isRefused(game: Game, folder: string, pc: PcGameFolders): boolean {
    if (isFolder(resolvedFolder(folder, pc), pc) !== true) return false;
    const locations = game.inputs.filter(i => i.folders.includes(folder));
    /* an agreed folder has no location: the rule judges it by its own name */
    if (locations.length === 0) {
        const judged = judgeOffered(folder, [], pc);
        /* one that leads elsewhere now is not the folder the yes was for (GAMEDIR-08) */
        return judged.verdict !== 'game' || judged.dir !== resolvedFolder(folder, pc);
    }
    return locations.every(at => typeof readableInputs(folder, at, pc) === 'string');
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
    /** the folders of any game: a hidden plugin's, or one with no map builder, has a look per folder
     * and not the whole look */
    places(game: Game, owner: Owner): readonly ReadPlace[];
}

/** Looks every time: for a caller whose answer must be what the disk holds now (a build's start). */
export const lookEveryTime = (pc: PcGameFolders): FolderChecksAt => ({
    of: (game, owner) => lookAtFolders(game, pc, owner),
    places: (game, owner) => placesOfGame(game, pc, owner),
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
