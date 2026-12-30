import {
    ANY_SUBFOLDER,
    guardNotNull,
    type MapsBuilt,
    type PluginManifest,
    type ReadPlace,
} from '@mabelguide/sdk';
import { lastRunOf, readMapsBuilt, type InstalledAssetCode } from '../assets/build-record.js';
import { placesOfGame } from '../game-folders/agreed-folders.js';
import {
    lookAtFolders,
    seenOnce,
    type FolderChecked,
    type FolderChecksAt,
} from '../game-folders/folder-checks.js';
import { UnreadablePath, type FolderHost } from '../game-folders/folder-host.js';
import { subfolderPath } from '../game-folders/switched-off.js';
import {
    resolvedFolder,
    writtenPath,
    type PcGameFolders,
    type RunningFolderSource,
} from '../game-folders/game-folders.js';
import { hasNotices } from './notices.js';

/*
 * Everything the plugin list (`GET /api/plugins`) wants from the disk, found in one look (SETTINGS-851):
 * where the PC's game folders are, what each game's folders hold, and what is built. The daemon has
 * the look made on another thread (listing-thread.ts), so what is asked and what is found are plain
 * data; `listedFrom` makes of it what the list reads. The player's own answers (blocks, grants) are
 * never in it: the list reads those itself, when it is made (SETTINGS-644).
 */

type Game = PluginManifest['games'][number];

/** One game to look for. */
export interface LookGame {
    pluginId: string;
    game: Game;
    /** whether an installed plugin builds its maps: its folders are looked at in full */
    offered: boolean;
    /** where its maps are, and the installed code that builds them; null for a hidden plugin's */
    maps: { dir: string; installed: InstalledAssetCode | null } | null;
}

export interface LookAsk {
    games: LookGame[];
    /** the loaded plugins and their folders, for their notices */
    plugins: Array<{ id: string; dir: string }>;
    /** the folders the player blocked, by the names they are saved as */
    blockedFolders: string[];
}

interface MapsFound {
    maps: MapsBuilt;
    lastRun: ReturnType<typeof lastRunOf>;
}

/** What a look found, as plain data. */
export interface LookFound {
    roots: Omit<PcGameFolders, 'host' | 'running' | 'disk'>;
    checked: Array<[string, FolderChecked]>;
    /** every game's folders, as a paired screen and as any other is told of them */
    places: Array<[string, ReadPlace[]]>;
    maps: Array<[string, MapsFound]>;
    notices: string[];
    /** where every folder read and the blocked ones lead, by path; null: it can't be followed */
    real: Array<[string, string | null]>;
}

const checkKey = (game: Game, of: { pluginId: string; paired: boolean }) =>
    `${of.pluginId}\n${game.id}\n${of.paired}`;

/* the named subfolders of the places, by path: one may be a link into a switched-off folder (FILES-43) */
const subfoldersOf = (places: LookFound['places'], pc: PcGameFolders): string[] =>
    places
        .flatMap(([, of]) => of)
        .flatMap(({ folder, sub }) => {
            const from = resolvedFolder(folder, pc);
            const reached = sub !== null && sub !== ANY_SUBFOLDER && !/^[~@]/.test(from);
            return reached ? [subfolderPath(from, sub, pc)] : [];
        });

/* where `names` lead, for the list to tell a blocked folder by any name it has (SETTINGS-76) */
function realFolders(names: Iterable<string>, pc: PcGameFolders): LookFound['real'] {
    /* an agreed folder's alias is the record's to resolve, never a path */
    const paths = [...names].filter(n => !n.startsWith('@')).map(n => writtenPath(n, pc.homePath));
    return [...new Set(paths)].map(p => {
        try {
            return [p, pc.host.realFolder(p)];
        } catch (e) {
            /* Recovered: kept as "can't be followed": the list then knows the folder by its name */
            void e;
            return [p, null];
        }
    });
}

/** Looks at the disk for all of `ask`, each folder and file once. */
export function lookForListing(
    live: PcGameFolders,
    ask: LookAsk,
    log: (line: string) => void,
): LookFound {
    const pc = seenOnce(live);
    const look = (): LookFound => {
        const checked = ask.games.flatMap(({ game, pluginId, offered }) =>
            (offered ? [true, false] : []).map((paired): [string, FolderChecked] => [
                checkKey(game, { pluginId, paired }),
                lookAtFolders(game, pc, { pluginId, paired }),
            ]),
        );
        const inFull = new Map(checked);
        const places = ask.games.flatMap(({ game, pluginId }) =>
            [true, false].map((paired): [string, ReadPlace[]] => {
                const key = checkKey(game, { pluginId, paired });
                return [
                    key,
                    inFull.get(key)?.places ?? placesOfGame(game, pc, { pluginId, paired }),
                ];
            }),
        );
        const named = [
            ...checked.flatMap(([, c]) => c.choices.sources.map(s => s.folder)),
            ...places.flatMap(([, of]) => of.map(p => p.folder)),
        ];
        const { host: _host, running: _running, disk: _disk, ...roots } = pc;
        return {
            roots,
            checked,
            places,
            maps: ask.games.flatMap(({ game, maps }): LookFound['maps'] =>
                maps === null
                    ? []
                    : [
                          [
                              game.id,
                              {
                                  maps: readMapsBuilt(maps.dir, maps.installed),
                                  lastRun: lastRunOf(maps.dir),
                              },
                          ],
                      ],
            ),
            notices: ask.plugins.filter(p => hasNotices(p.id, p.dir, log)).map(p => p.id),
            real: realFolders([...named, ...subfoldersOf(places, pc), ...ask.blockedFolders], pc),
        };
    };
    return pc.running ? pc.running.onOneRead(look) : look();
}

/** A look as the list reads it: nothing here asks the disk. */
export interface ListingLook {
    pc: PcGameFolders;
    checks: FolderChecksAt;
    mapsBuilt(gameId: string): MapsBuilt;
    lastRun(gameId: string): MapsFound['lastRun'];
    hasNotices(pluginId: string): boolean;
    /** whether the look says where the folder leads: one blocked since may be a new name */
    follows(folder: string): boolean;
}

/* what the look found for `key`; it was asked for every game listed, so none is missing */
function foundFor<T>(found: ReadonlyMap<string, T>, key: string): T {
    const value = found.get(key);
    guardNotNull(value, () => `the look at the disk left out ${key}`);
    return value;
}

/** What the list reads from `found`, with the daemon's own host and record of agreed folders. */
export function listedFrom(
    found: LookFound,
    live: { host: FolderHost; running?: RunningFolderSource | undefined },
): ListingLook {
    const real = new Map(found.real);
    const checked = new Map(found.checked);
    const places = new Map(found.places);
    const maps = new Map(found.maps);
    const { running } = live;
    const pc: PcGameFolders = {
        ...found.roots,
        host: {
            ...live.host,
            realFolder: folder => {
                const leads = real.get(folder);
                if (leads === undefined || leads === null)
                    throw new UnreadablePath(folder, 'not followed by the look');
                return leads;
            },
        },
        ...(running ? { running } : {}),
    };
    return {
        pc,
        checks: {
            of: (game, owner) => foundFor(checked, checkKey(game, owner)),
            places: (game, owner) => foundFor(places, checkKey(game, owner)),
        },
        mapsBuilt: gameId => foundFor(maps, gameId).maps,
        lastRun: gameId => foundFor(maps, gameId).lastRun,
        hasNotices: pluginId => found.notices.includes(pluginId),
        follows: folder => folder.startsWith('@') || real.has(writtenPath(folder, pc.homePath)),
    };
}
