import type { FileLine, BuildAsk, MapsBuilt, PluginView } from '@gameslate/sdk';
import { declaredFiles, fileLines, pluginPermissions } from '@gameslate/sdk';
import { PERMISSION_CONTEXT, updateNotices } from '../config/build-pins.js';
import { resolvedFolder, type PcGameFolders } from '../game-folders/game-folders.js';
import { agreedLines, gameFolderChoices } from '../game-folders/agreed-folders.js';
import { gameBuildOf } from './game-build.js';
import type { PluginControl } from './control.js';
import type { FileGrants } from './file-grants.js';
import type { PluginInstaller } from '../install/installer.js';
import { hasNotices } from './notices.js';
import { untestedToSay } from './tested-with.js';
import type { LoadedPlugins } from './loader.js';
import { folderIsBlocked, type BlocksNow } from '../attach/reading-blocks.js';

/** What `pluginViewOf` reads from the control. */
export interface PluginViewContext {
    loaded: LoadedPlugins;
    blocks: BlocksNow;
    coreVersion: string;
    install?: { installer: PluginInstaller };
    log: (line: string) => void;
    fileGrants: FileGrants;
    mapsBuilt: (gameId: string) => MapsBuilt;
    /** asked for the PC's answer to the first-run build question (FIRSTRUN-10 to 15) */
    control: PluginControl;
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

/** One plugin as GET /api/plugins lists it: its switches, what it may read, and each game with
 * its folders and blocks (SETTINGS-72, 73, 76). */
export function pluginViewOf(
    ctx: PluginViewContext,
    { manifest, dir }: LoadedPlugins['plugins'][number],
    pc: PcGameFolders,
    paired: boolean,
): PluginView {
    const { loaded, blocks } = ctx;
    const gameBlocked = (id: string) => blocks.kind === 'problem' || blocks.games.has(id);
    const folderBlocked = (f: string) =>
        blocks.kind === 'problem' ||
        folderIsBlocked(blocks.folders, f, name => resolvedFolder(name, pc));
    const ids = new Set(manifest.games.map(g => g.id));
    /* the old plugin-wide switches, as the per-game ones make them: live is on while every game is
     * followed live, maps while some folder is on (or none is offered) (SETTINGS-267, 268) */
    const offeredFolders = manifest.games.flatMap(g =>
        loaded.assets.has(g.id)
            ? gameFolderChoices(g, pc, { pluginId: manifest.id, paired }).sources.map(s => s.folder)
            : [],
    );
    const liveOn =
        blocks.kind === 'ok' &&
        !blocks.heldLive.has(manifest.id) &&
        manifest.games.every(g => !blocks.liveOff.has(g.id));
    const mapsOn =
        blocks.kind === 'ok' &&
        !blocks.heldAssets.has(manifest.id) &&
        (offeredFolders.length === 0 || offeredFolders.some(f => !folderBlocked(f)));
    return {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        untested: untestedToSay(manifest.testedWith, ctx.coreVersion),
        updateNotices: updateNotices(manifest),
        installed: ctx.install?.installer.info(manifest.id, dir) ?? null,
        notices: hasNotices(manifest.id, dir, ctx.log),
        author: manifest.author ?? null,
        credits: manifest.credits ?? [],
        mayRead: pluginPermissions(manifest, PERMISSION_CONTEXT).map(p => p.label),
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
        files: agreedLines(ctx.fileGrants.view(manifest), manifest, pc, paired),
        games: manifest.games.map(g => {
            const choices = loaded.assets.has(g.id)
                ? gameFolderChoices(g, pc, { pluginId: manifest.id, paired })
                : { sources: [], unoffered: [], found: null };
            return {
                id: g.id,
                title: g.title,
                ...choices,
                sources: choices.sources.map(f => ({ ...f, blocked: folderBlocked(f.folder) })),
                blocked: gameBlocked(g.id),
                ...(loaded.assets.has(g.id) ? { lookedFor: lookedForLines(g) } : {}),
                maps: ctx.mapsBuilt(g.id),
                ...(loaded.assets.has(g.id)
                    ? withBuild(gameBuildOf(ctx.control, g, { pluginId: manifest.id, pc, paired }))
                    : {}),
            };
        }),
    };
}
