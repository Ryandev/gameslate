import path from 'node:path';
import { renewedOfferUp } from '../game-folders/agreed-folders.js';
import { buildFolder, endedOf } from './game-build.js';
import { lastRunOf } from '../assets/build-record.js';
import { isReviewQuestion } from './file-grants.js';
import type { PluginControl } from './control.js';

/*
 * A game's maps build by themselves when it launches (docs/specs/map.md, MAP-80..86): the PC sees
 * the game's state arrive, and starts the same build the cog's "Build maps" would, once the player
 * has agreed to the files its plugin reads. No request causes it.
 */

/* per control: the game being started now, the one game waiting for the running job to end, and
 * what was last said about each game, so one reason is logged once and not per sample */
interface Watch {
    starting: string | null;
    pending: string | null;
    said: Map<string, string>;
    /* the failure last logged per game, forgotten when a try ends without one (MAP-106) */
    failed: Map<string, string>;
}
const watches = new WeakMap<PluginControl, Watch>();

function watchOf(control: PluginControl): Watch {
    let w = watches.get(control);
    if (!w) {
        const made: Watch = { starting: null, pending: null, said: new Map(), failed: new Map() };
        w = made;
        watches.set(control, made);
        /* the waiting game starts when the job ends (MAP-86) */
        control.onJobEnd = () => void next(control, made);
    }
    return w;
}

/** A game's state has just started to arrive: builds its maps when they should (MAP-80). Never
 * rejects: a failure is logged, and the state's own path goes on. While a job runs or another
 * game is being started, one game is kept to start when that ends and the rest are dropped:
 * a sample per second of two games repeats nothing (MAP-86). */
export function buildOnLaunch(control: PluginControl, gameId: string): Promise<void> {
    const w = watchOf(control);
    const busy =
        w.starting ?? (control.currentJob()?.state === 'running' ? runningGame(control) : null);
    if (busy !== null) {
        if (busy !== gameId && w.pending === null) w.pending = gameId;
        return Promise.resolve();
    }
    return attempt(control, w, gameId);
}

const runningGame = (control: PluginControl): string => control.currentJob()?.gameId ?? '';

async function attempt(control: PluginControl, w: Watch, gameId: string): Promise<void> {
    w.starting = gameId;
    try {
        await start(control, w, gameId);
        w.failed.delete(gameId);
    } catch (e: unknown) {
        /* Reported: a failure here must not reach the state's own path; the log says it, once
         * for each game and message, as a pid the system will not answer for fails every launch */
        const why = String(e);
        if (w.failed.get(gameId) !== why) {
            w.failed.set(gameId, why);
            control.opts.log(`[maps] building ${gameId} on launch failed: ${why}`);
        }
    } finally {
        w.starting = null;
    }
    await next(control, w);
}

/* the waiting game, once nothing runs */
async function next(control: PluginControl, w: Watch): Promise<void> {
    if (w.starting !== null || control.currentJob()?.state === 'running') return;
    const gameId = w.pending;
    w.pending = null;
    if (gameId !== null) await attempt(control, w, gameId);
}

async function start(control: PluginControl, w: Watch, gameId: string): Promise<void> {
    const { opts } = control;
    const owner = control.ownerOf(gameId);
    const installed = control.loadedPlugins().assets.get(gameId)?.assetCode;
    if (!owner || !installed) return;
    if (control.mapsHeld({ pluginId: owner.id, gameId }) || control.gameBlocked(gameId)) return;
    if (control.mapsBuilt(gameId).state !== 'none') return;
    const said = (why: string) => {
        if (w.said.get(gameId) === why) return;
        w.said.set(gameId, why);
        opts.log(`[maps] not building ${gameId} on launch: ${why}`);
    };
    if (declined(control, { gameId, pluginId: owner.id }, installed.sha256, said)) return;
    const files = control.filesProblem(owner, gameId);
    /* not agreed yet: nothing is read, and the Map asks (MAP-82) */
    if (files !== null && isReviewQuestion(files)) return;
    if (files !== null) return said(files);
    await opts.refreshFolders();
    /* blocked while the folders were looked up (MAP-83) */
    if (control.gameBlocked(gameId)) return;
    const game = owner.games.find(g => g.id === gameId);
    if (!game) return;
    const folder = launchFolder(control, game, owner.id);
    if (typeof folder !== 'string') return said(folder.why);
    const refused = control.startJob(gameId, folder, 'launch');
    if (refused !== null) said(refused);
}

/* the folder a launch builds from, or why none: the question about a renewed offer is the
 * player's first, and a build from the old files now would end it (SETTINGS-713) */
function launchFolder(
    control: PluginControl,
    game: Parameters<typeof buildFolder>[1],
    pluginId: string,
): string | { why: string } {
    const pc = control.opts.gameFolders();
    if (renewedOfferUp(game, pc, pluginId))
        return { why: 'a folder agreed to waits for a yes again' };
    return (
        buildFolder(control, game, { pluginId, pc, paired: false }) ?? {
            why: 'no folder to build from',
        }
    );
}

/* A cancel or a failure of this very asset code is the player's no, kept on disk: only a run cut
 * short, or a new asset code, builds again by itself (MAP-81, MAP-85) */
function declined(
    control: PluginControl,
    game: { gameId: string; pluginId: string },
    sha256: string,
    said: (why: string) => void,
): boolean {
    const { gameId } = game;
    /* the player's Not now to this very game keeps it (FIRSTRUN-12, 14); another game of the plugin
     * asked or said yes to changes nothing here */
    if (control.opts.buildQuestion?.isDeclined(gameId, game.pluginId)) {
        said('the player said Not now');
        return true;
    }
    if (endedOf(control, gameId, sha256) !== null) return true;
    const last = lastRunOf(path.join(control.opts.localAssetsDir, gameId));
    /* a run of another process (`extract-assets` in a terminal) is on: two would write one folder
     * (MAP-106); said, since a reused pid holds a build back the same way */
    if (last?.runningElsewhere) {
        said('a process that began an earlier build is still running');
        return true;
    }
    return !!last && !last.unfinished && last.outcome !== 'done' && last.sha256 === sha256;
}
