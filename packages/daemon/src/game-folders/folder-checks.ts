import { monotonicMs } from '@gameslate/sources';
import type { PluginManifest, ReadPlace } from '@gameslate/sdk';
import { gameFolderChoices, inputLocationFor, placesOfGame, type Owner } from './agreed-folders.js';
import type { PcGameFolders } from './game-folders.js';
import { readableInputs } from './input-folders.js';

/*
 * What looking at a game's folders on the disk found, kept for a short while
 * (docs/specs/settings.md, SETTINGS-642 to 644). A PC that is building maps is asked for its
 * plugins by every open page, and each answer looked at every game's folders again, on the one
 * thread that also answers the health check.
 *
 * Only what the disk says is kept. Whether the player blocked a game or a folder is read when
 * each answer is made, so a block (or an allow) shows at once and a blocked folder is never
 * the one a build would use (PRINCIPLES, "We ask first").
 */

type Game = PluginManifest['games'][number];

/** How long what the disk said is kept: a page asks about once a second while a build runs, so
 * the folders are looked at about every other time; a file the player puts in a folder shows in
 * a build's offer within this. */
export const FOLDER_CHECKS_LIFETIME_MS = 2000;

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

/** What the folder checks of one request ask: kept or looked at. */
export interface FolderChecksAt {
    of(game: Game, owner: Owner): FolderChecked;
    /** the game's folders and whether each is there, for a game that is not looked at in full
     * (a hidden plugin's, one with no map builder): a look per folder, not the whole look */
    places(game: Game, owner: Owner): ReadPlace[];
}

/** Looks every time: for a caller whose answer must be what the disk holds now (a build's start). */
export const lookEveryTime = (pc: PcGameFolders): FolderChecksAt => ({
    of: (game, owner) => lookAtFolders(game, pc, owner),
    places: (game, owner) => placesOfGame(game, pc, owner),
});

/* The PC's folders with where a link leads kept for as long as they are: the list names a folder
 * by it for every block (`resolvedFolder`), which followed each link on the disk every time.
 * Only the list uses these roots; what decides whether a game is read (the gate, the consent
 * prompt, a build's start) asks the PC afresh. A link that fails is kept failing too. */
function followedOnce(pc: PcGameFolders): PcGameFolders {
    const followed = new Map<string, { real: string } | { failed: unknown }>();
    const realFolder = (folder: string): string => {
        let held = followed.get(folder);
        if (held === undefined) {
            try {
                held = { real: pc.host.realFolder(folder) };
            } catch (e) {
                /* Reported: kept as the failure and thrown again to whoever asks, as the host would */
                held = { failed: e };
            }
            followed.set(folder, held);
        }
        if ('failed' in held) throw held.failed;
        return held.real;
    };
    return { ...pc, host: { ...pc.host, realFolder } };
}

interface Kept {
    at: number;
    /** when the PC's folders it was looked at through were made (SETTINGS-679); `undefined` for
     * folders not made by `pc()`, which have no age of their own */
    rootsAt: number | undefined;
    stamp: string;
    value: FolderChecked;
}

/**
 * The kept folder checks of a daemon. A check is kept for `lifetimeMs`, and only while nothing
 * that could change it has: the agreed-folders record or what was found for a game (its stamp),
 * the PC's own word on where the player's files are, and every call of `invalidate` (a plugin
 * installed, updated or removed, a change of the PC's word on its folders).
 */
export class FolderChecks {
    private generation = 0;
    private readonly kept = new Map<string, Kept>();
    private roots: { at: number; generation: number; pc: PcGameFolders } | null = null;
    private readonly rootsMadeAt = new WeakMap<PcGameFolders, number>();

    constructor(
        private readonly now: () => number = monotonicMs,
        private readonly lifetimeMs: number = FOLDER_CHECKS_LIFETIME_MS,
    ) {}

    /** Forgets everything kept: the next request looks again. */
    invalidate(): void {
        this.generation += 1;
        this.kept.clear();
        this.roots = null;
    }

    /** Forgets the PC's folders only: the next request makes them again, the checks kept for the
     * games stay (they are judged by what the PC says, which is part of their stamp). */
    forgetRoots(): void {
        this.roots = null;
    }

    /** The PC's folders (where the games are, what is never read), made by `make` no more often
     * than the lifetime allows. */
    pc(make: () => PcGameFolders): PcGameFolders {
        const now = this.now();
        const held = this.roots;
        if (held && held.generation === this.generation && now - held.at < this.lifetimeMs)
            return held.pc;
        const pc = followedOnce(make());
        this.roots = { at: now, generation: this.generation, pc };
        this.rootsMadeAt.set(pc, now);
        return pc;
    }

    /* Kept only while it and the folders it was looked at through are both within the lifetime:
     * a check made late in the folders' life must not outlive them by its own lifetime, or the
     * list is nearly twice the lifetime behind the disk (SETTINGS-679). */
    private usable(held: Kept | undefined, stamp: string): held is Kept {
        if (held === undefined || held.stamp !== stamp) return false;
        const now = this.now();
        const young = (at: number) => now - at < this.lifetimeMs;
        return young(held.at) && (held.rootsAt === undefined || young(held.rootsAt));
    }

    /** The checks for one request, which judges the kept ones by `pc` as it is now. A game is looked
     * at at most once for the request, however many times its list asks (SETTINGS-655). */
    at(pc: PcGameFolders): FolderChecksAt {
        const stamp = `${this.generation}|${pc.buildFoldersProblem ?? ''}|${pc.running?.stamp() ?? ''}`;
        const rootsAt = this.rootsMadeAt.get(pc);
        const thisRequest = new Map<string, FolderChecked>();
        const keyOf = (game: Game, owner: Owner) =>
            `${owner.pluginId}\n${game.id}\n${owner.paired}`;
        return {
            of: (game, owner) => {
                const key = keyOf(game, owner);
                const seen = thisRequest.get(key);
                if (seen) return seen;
                const held = this.kept.get(key);
                if (this.usable(held, stamp)) {
                    thisRequest.set(key, held.value);
                    return held.value;
                }
                const value = lookAtFolders(game, pc, owner);
                /* kept from when the look ended: one slower than the lifetime is still reused */
                this.kept.set(key, { at: this.now(), rootsAt, stamp, value });
                thisRequest.set(key, value);
                return value;
            },
            places: (game, owner) => {
                const key = keyOf(game, owner);
                const held = this.kept.get(key);
                const seen =
                    thisRequest.get(key) ?? (this.usable(held, stamp) ? held.value : undefined);
                return seen ? seen.places : placesOfGame(game, pc, owner);
            },
        };
    }
}
