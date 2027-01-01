import {
    mergedPlaces,
    type PluginManifest,
    type PluginView,
    type ReadPlace,
} from '@mabelguide/sdk';
import {
    folderIsBlocked,
    mapsHeldFor,
    type BlocksNow,
    type FolderResolver,
} from '../attach/reading-blocks.js';
import { folderResolver, writtenPath, type PcGameFolders } from '../game-folders/game-folders.js';
import { isInsideOff, offDirs, withOffInside } from '../game-folders/switched-off.js';
import type { ListingLook } from './listing-look.js';

/*
 * The folders the plugin list names (docs/specs/plugin-files.md, FILES-34, 41): what the look at the
 * disk found, with the player's own answer beside each. The answers are read as the list is made and
 * never with the look (SETTINGS-644).
 */

type Game = PluginManifest['games'][number];
type Off = ReadPlace['blocked'];
type Held = Extract<BlocksNow, { kind: 'ok' }>;

interface At {
    look: ListingLook;
    blocks: BlocksNow;
}

/* its folder is off, whatever else is, so the page may say so; else the game is (FILES-41) */
const offFor = (off: { folder: boolean; game: boolean }): Off => {
    if (off.folder) return 'folder';
    return off.game ? 'game' : undefined;
};

const withOff = (place: ReadPlace, blocked: Off): ReadPlace =>
    blocked === undefined ? place : { ...place, blocked };

/** Each game's folders as the list says them: off where the player blocked the folder or the game, the
 * game's maps are held (SETTINGS-672), or what was blocked can't be read. */
export const listedPlaces = ({ look, blocks }: At, of: { pluginId: string; paired: boolean }) => {
    const resolve = folderResolver(look.pc);
    const off = blocks.kind === 'ok' ? offDirs(blocks.folders, look.pc) : [];
    return (game: Game): ReadPlace[] =>
        look.checks.places(game, of).map(place => {
            if (blocks.kind === 'problem') return withOff(place, 'game');
            const folder =
                mapsHeldFor(blocks, of.pluginId, game.id) ||
                folderIsBlocked(blocks.folders, place.folder, resolve);
            const own = offFor({ folder, game: blocks.games.has(game.id) });
            const from = writtenPath(resolve(place.folder), look.pc.homePath);
            return own === 'folder'
                ? withOff(place, own)
                : withOffInside(withOff(place, own), from, off, look.pc);
        });
};

/** Whether nothing is read from a folder a game is offered: it is switched off, or each of its files is
 * in one that is (FILES-43). */
export function nothingReadFrom(
    { look, blocks }: { look: Pick<ListingLook, 'pc'>; blocks: BlocksNow },
    folder: string,
    readFrom: ReadonlyArray<readonly [string, readonly string[]]>,
): boolean {
    if (blocks.kind === 'problem') return true;
    const resolve = folderResolver(look.pc);
    if (folderIsBlocked(blocks.folders, folder, resolve)) return true;
    const dirs = readFrom.find(([name]) => name === folder)?.[1] ?? [];
    const off = offDirs(blocks.folders, look.pc);
    const from = resolve(folder);
    return dirs.length > 0 && dirs.every(dir => isInsideOff({ dir, from }, off, look.pc));
}

/** One game's found folder, and the folders the plugin's games are offered. */
interface FoundOf {
    pluginId: string;
    game: Game;
    offered: readonly { gameId: string; folder: string }[];
}

/* Which folders are off once the player said yes to the folder found for a game, as the permission
 * writer leaves them (SETTINGS-286, 670, 671): a hold on the game's maps ends, the found folder is on,
 * and the other folders offered now are switched off one by one. Without a hold nothing changes. */
function offAfterYes(
    blocks: Held,
    of: FoundOf,
    at: { dir: string; resolve: FolderResolver; pc: PcGameFolders },
) {
    const { pluginId, game, offered } = of;
    const isFound = (folder: string) => at.resolve(folder) === at.dir;
    const held = mapsHeldFor(blocks, pluginId, game.id);
    const ended = (gameId: string) =>
        held && (gameId === game.id || offered.some(o => o.gameId === gameId && isFound(o.folder)));
    const keptOff = new Set(
        offered
            .filter(o => blocks.heldAssets.has(pluginId) || ended(o.gameId))
            .map(o => at.resolve(o.folder)),
    );
    const isOff = (gameId: string, folder: string): boolean => {
        if (held && isFound(folder)) return false;
        return (
            folderIsBlocked(blocks.folders, folder, at.resolve) ||
            (held && keptOff.has(at.resolve(folder))) ||
            (mapsHeldFor(blocks, pluginId, gameId) && !ended(gameId))
        );
    };
    const found = at.pc.host.ruleForm(at.dir);
    const off = [
        ...offDirs(blocks.folders, at.pc),
        ...(held ? [...keptOff].map(dir => at.pc.host.ruleForm(dir)) : []),
    ].filter(dir => !held || dir !== found);
    return (gameId: string, place: ReadPlace): ReadPlace => {
        const own = offFor({
            folder: isOff(gameId, place.folder),
            game: blocks.games.has(gameId),
        });
        const from = writtenPath(at.resolve(place.folder), at.pc.homePath);
        return own === 'folder'
            ? withOff(place, own)
            : withOffInside(withOff(place, own), from, off, at.pc);
    };
}

/** The folder found for a game, with everything a build's question lists beside it, each folder once,
 * said as it stands after the yes: a sentence beside a yes is true once it is given (FILES-40, 41). */
export const foundAsAsked =
    ({ look, blocks }: At, of: { manifest: PluginManifest; offered: FoundOf['offered'] }) =>
    (game: Game): PluginView['games'][number]['found'] => {
        const { manifest, offered } = of;
        const pluginId = manifest.id;
        /* only a paired screen is told of a found folder (GAMEDIR-16) */
        const owner = { pluginId, paired: true };
        const { choices, offerDir } = look.checks.of(game, owner);
        const { found } = choices;
        if (!found || offerDir === null) return null;
        const names = new Set(found.places.map(p => p.folder));
        const saved = folderResolver(look.pc);
        /* a folder not agreed to yet has a name the record can't resolve */
        const resolve: FolderResolver = (folder, source) =>
            names.has(folder) ? offerDir : saved(folder, source);
        const after =
            blocks.kind === 'problem'
                ? (_gameId: string, place: ReadPlace) => withOff(place, 'game')
                : offAfterYes(
                      blocks,
                      { pluginId, game, offered },
                      { dir: offerDir, resolve, pc: look.pc },
                  );
        const places = found.places.map(p => after(game.id, p));
        const listed = manifest.games.flatMap(g =>
            look.checks.places(g, owner).map(p => after(g.id, p)),
        );
        return { ...found, places, asked: mergedPlaces([...places, ...listed]) };
    };
