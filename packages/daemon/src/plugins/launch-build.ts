import { gameFolderChoices } from '../game-folders/input-folders.js';
import { resolvedFolder } from '../game-folders/game-folders.js';
import { REVIEW_FIRST } from './file-grants.js';
import type { PluginControl } from './control.js';

/*
 * A game's maps build by themselves when it launches (docs/specs/map.md, MAP-80..84): the PC sees
 * the game's state arrive, and starts the same build the cog's "Build maps" would, once the player
 * has agreed to the files its plugin reads. No request causes it.
 */

/* per control, the games whose build started by itself this run: not started again (MAP-81) */
const started = new WeakMap<PluginControl, Set<string>>();

/** A game's state has just started to arrive: builds its maps when they should (MAP-80). Never
 * rejects: a failure is logged, and the state's own path goes on. */
export function buildOnLaunch(control: PluginControl, gameId: string): Promise<void> {
    return start(control, gameId).catch((e: unknown) => {
        /* Reported: a failure here must not reach the state's own path; the log says it */
        control.opts.log(`[maps] building ${gameId} on launch failed: ${String(e)}`);
    });
}

async function start(control: PluginControl, gameId: string): Promise<void> {
    const { opts } = control;
    const tried = started.get(control) ?? new Set<string>();
    started.set(control, tried);
    const owner = control.ownerOf(gameId);
    if (tried.has(gameId) || !owner || !control.loadedPlugins().assets.has(gameId)) return;
    if (!opts.settings.isOn(owner.id, 'assets') || opts.blocks.gameRefused(gameId)) return;
    if (control.mapsBuilt(gameId).state !== 'none') return;
    const files = control.filesProblem(owner);
    /* not agreed yet: nothing is read, and the Map asks (MAP-82) */
    if (files === REVIEW_FIRST) return;
    const said = (why: string) => opts.log(`[maps] not building ${gameId} on launch: ${why}`);
    if (files !== null) return said(files);
    await opts.refreshFolders();
    const pc = opts.gameFolders();
    const game = owner.games.find(g => g.id === gameId);
    if (!game) return;
    const folder = gameFolderChoices(game, pc).sources.find(
        s => opts.blocks.folderProblem(s.folder, f => resolvedFolder(f, pc)) === null,
    )?.folder;
    if (folder === undefined) return said('no folder to build from');
    const refused = control.startJob(gameId, folder);
    if (refused === null) tried.add(gameId);
    else said(refused);
}
