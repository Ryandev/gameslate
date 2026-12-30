import {
    ANY_SUBFOLDER,
    declaredFiles,
    fileLines,
    mergedPlaces,
    readPlaces,
    type PluginFiles,
    type PluginManifest,
    type PluginView,
    type ReadPlace,
} from '@mabelguide/sdk';
import { PRODUCT_NAME } from '../brand.js';
import { expandHome, judgeInputFolder, shown, type PcGameFolders } from './game-folders.js';
import { liveDisk } from './folder-disk.js';
import { coveredBy } from './pattern-cover.js';
import {
    holdsInputs,
    judgeOffered,
    locationSubfolders,
    offeredFolders,
    readableInputs,
    unofferedFolders,
    type ReadableInputs,
} from './input-folders.js';
import { subfolderProblem } from './running-folder.js';
import type { Check, Offer } from './running-folders.js';

/*
 * The folders the player agreed to for a game, offered beside the manifest's (docs/specs/
 * game-folder.md, GAMEDIR-06..10, 15), and the folder the PC found a game running from. Split
 * from input-folders.ts, which holds what a folder is read for.
 */

type Game = PluginManifest['games'][number];
type InputLocation = Game['inputs'][number];

/** Whose games these are: an agreement is for a plugin's game, and what a device that isn't paired
 * is told of one is its last part only (GAMEDIR-15, 16). */
export interface Owner {
    pluginId: string;
    paired: boolean;
}

/** How a folder is named to a device that isn't paired: its last part (WINDOWS-08). */
export const lastPart = (dir: string): string =>
    dir
        .split(/[\\/]/)
        .filter(p => p !== '')
        .pop() ?? dir;

/* whether the subfolders a location names lead inside `dir` and are judged as it is: the reason
 * when one isn't (GAMEDIR-06) */
function subfoldersProblem(location: InputLocation, dir: string, pc: PcGameFolders): string | null {
    for (const sub of locationSubfolders(location)) {
        const problem = subfolderProblem(pc.host.join(dir, sub), dir, sub, pc);
        if (problem !== null) return problem;
    }
    return null;
}

/* the real folders the manifest's own folders lead to, those the cog offers for the game */
function manifestDirs(game: Game, pc: PcGameFolders): string[] {
    return game.inputs.flatMap(input =>
        offeredFolders(input, pc).flatMap(folder => {
            const judged = judgeInputFolder(folder, locationSubfolders(input), pc);
            return judged.verdict === 'game' ? [judged.dir] : [];
        }),
    );
}

/** What the PC makes of a folder it found a game running from, for the offer (GAMEDIR-06, 10):
 * not asked about when the manifest already offers it, refused when a subfolder a pattern names
 * leads out or is no place to read, asked about when it holds a file the plugin declares. */
export const askableFolder =
    (game: Game, pc: PcGameFolders) =>
    (dir: string): Check => {
        if (manifestDirs(game, pc).includes(dir)) return 'skip';
        /* the subfolders first: a link out is refused before any file name is listed (GAMEDIR-06) */
        const refused = game.inputs.map(input => subfoldersProblem(input, dir, pc)).find(p => p);
        if (refused) return { refused };
        return game.inputs.some(input => holdsInputs(input, dir, pc, true)) ? 'ask' : 'skip';
    };

/* the location as an agreement to `dir` covers it: only the files shown with that yes (GAMEDIR-45),
 * so a file declared since is not read from the folder until the player says yes again */
function agreedLocation(location: InputLocation, shownFiles: readonly string[]): InputLocation {
    return { ...location, files: declaredFiles(location).filter(p => coveredBy(p, shownFiles)) };
}

const agreedFilesOf = (pc: PcGameFolders, owner: { pluginId: string; game: Game; dir: string }) =>
    pc.running?.agreedFiles(owner.pluginId, owner.game.id, owner.dir) ?? [];

/* why nothing is read from an agreed folder the folder rule allows: it holds none of the game's files,
 * or only ones the yes was not for, which the next offer asks about (GAMEDIR-49, 53) */
function whyNothingHeld(
    game: Game,
    pc: PcGameFolders,
    of: { dir: string; name: string; files: readonly string[]; askedAgain: string },
): string {
    if (of.files.length === 0) return of.askedAgain;
    const check = askableFolder(game, pc)(of.dir);
    if (typeof check !== 'string') return check.refused;
    return check === 'ask'
        ? of.askedAgain
        : `${of.name} holds none of the files ${game.title} is built from`;
}

/* the folders the player agreed to for the game (GAMEDIR-08..10), each judged again now: offered
 * under the first location it holds files for, or not offered with why. An agreement with no files
 * recorded (GAMEDIR-49), or whose folder holds only files an update added (GAMEDIR-53), says it needs
 * the yes again, `again`, left out while its offer is up. */
function agreedChoices(game: Game, pc: PcGameFolders, owner: Owner) {
    const sources: Array<{ label: string; folder: string; shown: string; dir: string }> = [];
    const unoffered: Array<{ folder: string; reason: string; dir: string; again: boolean }> = [];
    const { running } = pc;
    const saidNo = running?.declined(owner.pluginId, game.id) ?? [];
    for (const dir of running?.agreed(owner.pluginId, game.id) ?? []) {
        const alias = running?.aliasOf(dir) ?? dir;
        const name = owner.paired ? shown(dir, pc.homePath) : lastPart(dir);
        const files = agreedFilesOf(pc, { pluginId: owner.pluginId, game, dir });
        /* starting the game only helps while the offer can still come: after a no it can't, and
         * Remove permissions is how the player is asked again (SETTINGS-712) */
        const askedAgain = saidNo.includes(dir)
            ? `${PRODUCT_NAME} reads nothing from ${name}: you said no; Remove permissions on the game's page asks again`
            : `${PRODUCT_NAME} needs your yes again for ${name}: start the game, then answer on its permissions page`;
        let refusal: string | null = null;
        const location = game.inputs.find(whole => {
            const input = agreedLocation(whole, files);
            const judged = judgeOffered(alias, locationSubfolders(input), pc);
            if (judged.verdict !== 'game' || judged.dir !== dir) {
                refusal = judged.verdict === 'game' ? `${name} now leads elsewhere` : judged.reason;
                return false;
            }
            return holdsInputs(input, dir, pc, true);
        });
        if (location) {
            sources.push({ label: location.label, folder: alias, shown: name, dir });
            continue;
        }
        const reason = refusal ?? whyNothingHeld(game, pc, { dir, name, files, askedAgain });
        unoffered.push({
            folder: name,
            reason: owner.paired ? reason : `${name} is not offered`,
            dir,
            again: reason === askedAgain,
        });
    }
    return { sources, unoffered };
}

/** A game's folders for the cog: those offered, with their location's label, and those that
 * exist but aren't offered, with why; and the folder found for it. A folder can exist and hold
 * none of the game's files (EmuDeck's placeholder folders): it's offered only while no other
 * folder holds any. A folder the player agreed to (GAMEDIR-10) counts with the manifest's: those
 * holding files come first, a manifest folder holding none is left out while any holds some, and
 * one the manifest offers too is listed once. The record that can't be read and the folders the
 * PC refused are said (GAMEDIR-09, 11). A device that isn't paired is told no found folder. */
export function gameFolderChoices(
    game: Game,
    pc: PcGameFolders,
    owner: Owner,
): {
    sources: Array<{ label: string; folder: string; shown?: string }>;
    unoffered: PluginView['games'][number]['unoffered'];
    /** `asked` is the list's to fill: it depends on the player's answers (listed-places.ts) */
    found: PluginView['games'][number]['found'];
    /** the real folder of `found`, for the PC alone: no answer to a device holds it (GAMEDIR-07) */
    offerDir: string | null;
} {
    const theirs = manifestDirs(game, pc);
    const agreed = agreedChoices(game, pc, owner);
    const extra = agreed.sources.filter(s => !theirs.includes(s.dir));
    const manifest = game.inputs.flatMap(input =>
        offeredFolders(input, pc).map(folder => ({
            label: input.label,
            folder,
            holds: extra.length === 0 || offeredHolds(input, folder, pc),
        })),
    );
    const keep = extra.length === 0 ? manifest : manifest.filter(m => m.holds);
    const offer = owner.paired
        ? pc.running?.offer({ pluginId: owner.pluginId, game }, pc, askableFolder(game, pc))
        : undefined;
    const problem = pc.running?.problem();
    const sources = [
        ...keep.map(({ label, folder }) => ({ label, folder })),
        ...extra.map(({ label, folder, shown: name }) => ({ label, folder, shown: name })),
    ];
    /* a refused found folder is said when something is offered beside it or nothing else can be
     * built from; a game whose own folders work isn't told its program sits in /usr/bin (GAMEDIR-09) */
    const sayRefused = offer?.kind === 'offer' || sources.length === 0;
    /* the move sentence is for a player whose files sit only in a refused place: one whose own
     * folder already holds them isn't told to move (GAMEDIR-42) */
    const ownFolderHolds =
        extra.length > 0 ||
        game.inputs.some(input =>
            offeredFolders(input, pc).some(folder => offeredHolds(input, folder, pc)),
        );
    return {
        sources,
        unoffered: [
            ...game.inputs.flatMap(input => unofferedFolders(input, pc)),
            ...agreed.unoffered
                .filter(u => !(u.again && offer?.kind === 'offer' && offer.dir === u.dir))
                /* the manifest's own copy of the folder is listed: nothing is asked or said of this
                 * one (SETTINGS-712, FILES-40) */
                .filter(u => !theirs.includes(u.dir))
                .map(({ folder, reason }) => ({ folder, reason })),
            ...(problem ? [{ folder: 'Folders you agreed to', reason: problem }] : []),
            /* the move sentence is said whatever else is listed: an empty folder doesn't cure it */
            ...(offer
                ? offer.refused
                      .filter(r => sayRefused || (r.advice && !ownFolderHolds))
                      .map(({ folder, reason }) => ({ folder, reason }))
                : []),
        ],
        ...offeredNow(offer, game, pc),
    };
}

/** Whether the folder the game is found running from is one already agreed to and is offered again
 * (GAMEDIR-46, 49): the answer is the player's before anything is built from the old files
 * (SETTINGS-713). */
export function renewedOfferUp(game: Game, pc: PcGameFolders, pluginId: string): boolean {
    const offer = pc.running?.offer({ pluginId, game }, pc, askableFolder(game, pc));
    if (offer?.kind !== 'offer') return false;
    return (pc.running?.agreed(pluginId, game.id) ?? []).includes(offer.dir);
}

/* the folder offered now, with what it is read for, and where it really is */
function offeredNow(offer: Offer | undefined, game: Game, pc: PcGameFolders) {
    if (offer?.kind !== 'offer') return { found: null, offerDir: null };
    const alias = pc.running?.aliasOf(offer.dir) ?? offer.dir;
    return { found: withLines(offer.found, game, alias), offerDir: offer.dir };
}

/* the line of the files an agreement to the found folder adds (agreedLines), said before it is
 * agreed so the build question shows what its yes allows (FIRSTRUN-90) */
function withLines(found: { id: string; folder: string }, game: Game, alias: string) {
    /* one line for the folder: every pattern of the game's locations under it, each said once */
    const patterns = [...new Set(game.inputs.flatMap(input => declaredFiles(input)))];
    const grants = patterns.map(pattern => ({ folder: found.folder, pattern }));
    /* the folder itself is there (the game runs from it); what is inside it is not said before the
     * player agrees (FILES-37). It goes by the name an agreed folder does, so a folder agreed to
     * before and asked about again is one folder (FILES-40) */
    const places = readPlaces(patterns.map(pattern => ({ folder: alias, pattern }))).map(p => ({
        ...p,
        shown: found.folder,
        ...(p.sub === null ? { here: true } : {}),
    }));
    return { ...found, lines: fileLines(grants), places, asked: [] };
}

/* whether an offered manifest folder holds a file the location takes (its verdict is known) */
function offeredHolds(location: InputLocation, folder: string, pc: PcGameFolders): boolean {
    const judged = judgeInputFolder(folder, locationSubfolders(location), pc);
    return judged.verdict === 'game' && holdsInputs(location, judged.dir, pc);
}

/** The location a game's offered folder belongs to: the manifest's naming it, or the first an
 * agreed folder holds files for, with only the files the agreement covers (GAMEDIR-45). */
export function inputLocationFor(
    game: Game,
    folder: string,
    pc: PcGameFolders,
    pluginId: string,
): InputLocation | undefined {
    if (!folder.startsWith('@')) return game.inputs.find(i => i.folders.includes(folder));
    const dir = pc.running?.resolve(folder);
    if (dir === null || dir === undefined) return undefined;
    const shownFiles = agreedFilesOf(pc, { pluginId, game, dir });
    const covered = game.inputs
        .map(i => agreedLocation(i, shownFiles))
        .find(i => subfoldersProblem(i, dir, pc) === null && holdsInputs(i, dir, pc, true));
    return covered;
}

/** What a job reads from `folder`, which must be one the cog offers for the game (a manifest's, or
 * one the player agreed to), with the location it belongs to; or why it may not (SETTINGS-43). */
export function jobInputsFor(
    game: Game,
    folder: string,
    pc: PcGameFolders,
    pluginId: string,
): (ReadableInputs & { location: InputLocation }) | string {
    const location = inputLocationFor(game, folder, pc, pluginId);
    const choices = gameFolderChoices(game, pc, { pluginId, paired: false });
    const unoffered = choices.unoffered.find(u => u.folder === folder);
    if (unoffered) return unoffered.reason;
    if (!location || !choices.sources.some(s => s.folder === folder))
        return 'that folder is not offered';
    const readable = readableInputs(folder, location, pc);
    return typeof readable === 'string' ? readable : { ...readable, location };
}

/** The file review's lines with the folders the player agreed to for the plugin's games added,
 * each with the files the plugin reads there, so an update with new patterns is seen with them
 * (GAMEDIR-15), and the same folder by folder for the pages (FILES-34). */
export function agreedLines(
    files: PluginFiles,
    manifest: PluginManifest,
    pc: PcGameFolders,
    toDevice: { paired: boolean; placesOf?: (game: Game) => readonly ReadPlace[] },
): PluginFiles {
    const { paired } = toDevice;
    const owner = { pluginId: manifest.id, paired };
    const placesOf = toDevice.placesOf ?? ((game: Game) => placesOfGame(game, pc, owner));
    const agreed = manifest.games.flatMap(game =>
        agreedGrants(game, pc, owner).map(({ shown: folder, pattern }) => ({ folder, pattern })),
    );
    return {
        ...files,
        lines: agreed.length === 0 ? files.lines : [...files.lines, ...fileLines(agreed)],
        /* without asset code nothing is read, whatever the locations say */
        places: manifest.assets ? mergedPlaces(manifest.games.flatMap(g => [...placesOf(g)])) : [],
    };
}

/* what an agreement to each of the game's folders covers: only the files that yes was for, since
 * those an update added are asked about with the offer (GAMEDIR-45). `folder` is the name its
 * permission goes by, `shown` how a screen says it. */
function agreedGrants(game: Game, pc: PcGameFolders, owner: Owner) {
    const { running } = pc;
    if (!running) return [];
    return running.agreed(owner.pluginId, game.id).flatMap(dir => {
        const agreedFor = running.agreedFiles(owner.pluginId, game.id, dir);
        const name = owner.paired ? shown(dir, pc.homePath) : lastPart(dir);
        return game.inputs.flatMap(input =>
            declaredFiles(input)
                .filter(pattern => coveredBy(pattern, agreedFor))
                .map(pattern => ({ folder: running.aliasOf(dir), shown: name, dir, pattern })),
        );
    });
}

/* whether a folder is on this PC; undefined when the PC can't look, which is not "missing" */
export function isFolder(dir: string, pc: PcGameFolders): boolean | undefined {
    try {
        return (pc.disk ?? liveDisk).stat(dir)?.isDirectory() ?? false;
    } catch {
        /* Recovered: a folder that may not be looked at is unknown, and the page then says neither */
        return undefined;
    }
}

/** What a game's maps are built from, folder by folder: the manifest's folders and those the player
 * agreed to, each marked with the PC's look at that very folder, a named subfolder included
 * (FILES-37). An agreed folder that a manifest's folder leads to is that one, once: the maps are
 * built from it by the manifest's name (FILES-40). Unmarked while the PC cannot say where it looks (FILES-19), and to a screen that is
 * not paired, which is not told which folders exist (FIRSTRUN-92). */
export function placesOfGame(game: Game, pc: PcGameFolders, owner: Owner): ReadPlace[] {
    const mayMark = owner.paired && pc.buildFoldersProblem === null;
    const marked = (place: ReadPlace, dir: string): ReadPlace => {
        if (!mayMark) return place;
        const { sub } = place;
        const parent = isFolder(dir, pc);
        const here =
            parent !== true || sub === null || sub === ANY_SUBFOLDER
                ? parent
                : isFolder(pc.host.join(dir, sub), pc);
        return here === undefined ? place : { ...place, here };
    };
    const declared = readPlaces(
        game.inputs.flatMap(input =>
            input.folders.flatMap(folder =>
                declaredFiles(input).map(pattern => ({ folder, pattern })),
            ),
        ),
    ).map(place => marked(place, expandHome(place.folder, pc.homePath)));
    const grants = agreedGrants(game, pc, owner);
    const offered = grants.length === 0 ? [] : manifestDirs(game, pc);
    const agreed = grants.filter(g => !offered.includes(g.dir));
    const named = new Map(agreed.map(g => [g.folder, g]));
    const theirs = readPlaces(agreed).flatMap(place => {
        const of = named.get(place.folder);
        return of ? [marked({ ...place, shown: of.shown }, of.dir)] : [];
    });
    return mergedPlaces([...declared, ...theirs]);
}
