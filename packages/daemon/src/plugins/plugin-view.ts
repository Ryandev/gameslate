import type { FolderChecked } from '../game-folders/folder-checks.js';
import type {
    FileLine,
    BuildAsk,
    InstalledInfo,
    PluginManifest,
    PluginView,
    ReadPlace,
} from '@mabelguide/sdk';
import { WINDOWS_PROGRAMS, type WindowsProgram } from '../attach/windows-programs.js';
import {
    declaredFiles,
    fileLines,
    pluginPermissions,
    worksWhere as sdkWorksWhere,
} from '@mabelguide/sdk';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
import { folderResolver } from '../game-folders/game-folders.js';
import { agreedLines } from '../game-folders/agreed-folders.js';
import type { FolderChecksAt } from '../game-folders/folder-checks.js';
import { gameBuildOf } from './game-build.js';
import { gameSystems, readsOnWindowsGame } from './game-systems.js';
import type { PluginControl } from './control.js';
import type { FileGrants } from './file-grants.js';
import type { PluginInstaller } from '../install/installer.js';
import { foundAsAsked, listedPlaces, nothingReadFrom } from './listed-places.js';
import type { ListingLook } from './listing-look.js';
import { untestedToSay } from './tested-with.js';
import type { LoadedPlugins } from './loader.js';
import { folderIsBlocked, mapsHeldFor, type BlocksNow } from '../attach/reading-blocks.js';

/** What `pluginViewOf` reads from the control. */
export interface PluginViewContext {
    loaded: LoadedPlugins;
    blocks: BlocksNow;
    coreVersion: string;
    install?: { installer: PluginInstaller };
    fileGrants: FileGrants;
    /** asked for the PC's answer to the first-run build question (FIRSTRUN-10 to 15) */
    control: PluginControl;
    /** what the disk said, kept a short while (SETTINGS-642): nothing here asks it again */
    look: ListingLook;
}

type ManifestGame = LoadedPlugins['plugins'][number]['manifest']['games'][number];

const withBuild = (build: BuildAsk | undefined) => (build ? { build } : {});

/** The files a game's maps are built from and the folders its manifest looks in, one line per
 * folder (FILES-32): the manifest's own declarations, never a path found on this PC. */
function lookedForLines(game: ManifestGame): FileLine[] {
    const grants = game.inputs.flatMap(input => {
        const patterns = declaredFiles(input);
        return input.folders.flatMap(folder => patterns.map(pattern => ({ folder, pattern })));
    });
    return fileLines(grants);
}

/* where a game's files are looked for (FILES-32), and its own part of what its plugin reads
 * (SETTINGS-857) */
function filesOfGame(
    game: ManifestGame,
    of: {
        builds: boolean;
        manifest: PluginManifest;
        placesOf: (game: ManifestGame) => ReadPlace[];
    },
): Pick<PluginView['games'][number], 'lookedFor' | 'places'> {
    return {
        ...(of.builds ? { lookedFor: lookedForLines(game) } : {}),
        ...(of.manifest.assets && game.inputs.length > 0 ? { places: of.placesOf(game) } : {}),
    };
}

/** What the plugin's page says it may read: its permissions, and the one value of a running game that
 * the PC itself looks up by the name the plugin gives (GAMEDIR-54). That one is no permission of the
 * plugin's code, which never sees the value, so an update that names one asks nothing again. */
const mayReadLines = (manifest: PluginManifest, builds: (gameId: string) => boolean): string[] => [
    ...pluginPermissions(manifest, PERMISSION_CONTEXT).map(p => p.label),
    ...manifest.games.flatMap(g =>
        g.dataFolderEnv !== undefined && builds(g.id)
            ? [
                  `Read one setting (environment variable) of ${g.title} while it runs, ${g.dataFolderEnv}, to find the folder its files are in`,
              ]
            : [],
    ),
];

/** What a device that isn't paired is told in place of a failed check's own words, which name the
 * address the plugin was added from (SETTINGS-360). */
export const CHECK_FAILED_WORD = 'The last update check failed';

/** The install record as a device that isn't paired may read it: the address (which may carry a
 * token) and any text made from it are left out; that the plugin was added by link, and that a
 * check failed, are kept (SETTINGS-360). */
function withoutAddress(info: InstalledInfo | null, paired: boolean): InstalledInfo | null {
    if (info === null || paired) return info;
    return {
        ...info,
        url: '',
        checkError: info.checkError === null ? null : CHECK_FAILED_WORD,
    };
}

/** Whether a Windows PC can read any of the plugin's games (FIRSTRUN-32): one read inside an
 * emulator Windows opens for its console, or a program the core's own list names for it. A native
 * program the list doesn't name isn't read, and nor is a console no Windows emulator is known
 * for (SETTINGS-887). */
export function readsOnWindows(
    manifest: PluginManifest,
    programs: readonly WindowsProgram[] = WINDOWS_PROGRAMS,
): boolean {
    return manifest.games.some(g => readsOnWindowsGame(gameSystems(manifest.id, g, programs)));
}

const withWhere = (where: ReturnType<typeof worksWhere>) => (where === undefined ? {} : { where });

/** Where a PC game works (SETTINGS-833): the sdk's rule, with the core's Windows list asked for the
 * builds it names for this plugin and game. */
export function worksWhere(
    pluginId: string,
    game: PluginManifest['games'][number],
    programs: readonly WindowsProgram[] = WINDOWS_PROGRAMS,
) {
    return sdkWorksWhere(game.builds ?? [], buildId =>
        programs.some(
            p => p.pluginId === pluginId && p.gameId === game.id && p.buildId === buildId,
        ),
    );
}

/* each folder the cog offers a game of the plugin that builds maps, with the game it is for */
function offeredFoldersOf(
    ctx: PluginViewContext,
    of: { manifest: PluginManifest; checks: FolderChecksAt; paired: boolean },
): { gameId: string; folder: string }[] {
    const { manifest, checks, paired } = of;
    return manifest.games.flatMap(g =>
        ctx.loaded.assets.has(g.id)
            ? checks
                  .of(g, { pluginId: manifest.id, paired })
                  .choices.sources.map(s => ({ gameId: g.id, folder: s.folder }))
            : [],
    );
}

/* a game no map is built for has no folders to choose from */
const NOT_BUILT: Pick<FolderChecked, 'choices' | 'readFrom'> = {
    choices: { sources: [], unoffered: [], found: null },
    readFrom: [],
};

/** One plugin as GET /api/plugins lists it: its switches, what it may read, and each game with
 * its folders and blocks (SETTINGS-72, 73, 76). */
export function pluginViewOf(
    ctx: PluginViewContext,
    { manifest, dir }: LoadedPlugins['plugins'][number],
    paired: boolean,
): PluginView {
    const { loaded, blocks, look } = ctx;
    const { pc, checks } = look;
    const placesOf = listedPlaces({ look, blocks }, { pluginId: manifest.id, paired });
    const gameBlocked = (id: string) => blocks.kind === 'problem' || blocks.games.has(id);
    const folderBlocked = (f: string) =>
        blocks.kind === 'problem' || folderIsBlocked(blocks.folders, f, folderResolver(pc));
    const ids = new Set(manifest.games.map(g => g.id));
    /* the old plugin-wide switches, as the per-game ones make them: live is on while every game is
     * followed live, maps while some folder is on (or none is offered) (SETTINGS-267, 268) */
    const offeredFolders = offeredFoldersOf(ctx, { manifest, checks, paired });
    const foundOf = foundAsAsked({ look, blocks }, { manifest, offered: offeredFolders });
    /* a game whose maps are held (its own hold, or its plugin's) counts its folders as blocked, as the
     * Permissions page does (SETTINGS-672) */
    const mapsHeld = (gameId: string) =>
        blocks.kind === 'ok' && mapsHeldFor(blocks, manifest.id, gameId);
    const liveOn =
        blocks.kind === 'ok' &&
        !blocks.heldLive.has(manifest.id) &&
        manifest.games.every(g => !blocks.liveOff.has(g.id));
    const mapsOn =
        blocks.kind === 'ok' &&
        !blocks.heldAssets.has(manifest.id) &&
        (offeredFolders.length === 0 ||
            offeredFolders.some(o => !mapsHeld(o.gameId) && !folderBlocked(o.folder)));
    return {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        untested: untestedToSay(manifest.testedWith, ctx.coreVersion),
        updateNotices: [],
        installed: withoutAddress(ctx.install?.installer.info(manifest.id, dir) ?? null, paired),
        notices: look.hasNotices(manifest.id),
        author: manifest.author ?? null,
        credits: manifest.credits ?? [],
        mayRead: mayReadLines(manifest, id => loaded.assets.has(id)),
        features: {
            live: {
                available: loaded.sources.some(s => ids.has(s.gameId)),
                on: liveOn,
            },
            assets: {
                available: manifest.games.some(g => loaded.assets.has(g.id)),
                on: mapsOn,
            },
        },
        readsOnWindows: readsOnWindows(manifest),
        files: agreedLines(ctx.fileGrants.view(manifest), manifest, pc, { paired, placesOf }),
        games: manifest.games.map(g => {
            const { choices, readFrom } = loaded.assets.has(g.id)
                ? checks.of(g, { pluginId: manifest.id, paired })
                : NOT_BUILT;
            return {
                id: g.id,
                title: g.title,
                ...choices,
                found: choices.found && foundOf(g),
                sources: choices.sources.map(f => ({
                    ...f,
                    blocked:
                        mapsHeld(g.id) || nothingReadFrom({ look, blocks }, f.folder, readFrom),
                })),
                blocked: gameBlocked(g.id),
                ...filesOfGame(g, { builds: loaded.assets.has(g.id), manifest, placesOf }),
                maps: look.mapsBuilt(g.id),
                ...withWhere(worksWhere(manifest.id, g)),
                ...(loaded.assets.has(g.id)
                    ? withBuild(
                          gameBuildOf(ctx.control, g, {
                              pluginId: manifest.id,
                              paired,
                              look,
                              blocks,
                          }),
                      )
                    : {}),
            };
        }),
    };
}
