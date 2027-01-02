import fs from 'node:fs';
import createDebug from 'debug';
import { guard, type PluginManifest } from '@mabelguide/sdk';
import { readPluginManifest } from '@mabelguide/sdk/host';
import { ThreadFailure } from '../plugins/thread-failure.js';
import { RejectedVersion } from './install-rejected.js';
import { settleInstall } from './install-recovery.js';
import type { InstallState } from './install-state.js';
import { currentDir, dropWorkingCopy, loadedFrom, swapIn } from './install-files.js';

const log = createDebug('mabel:install');

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface SwapDeps {
    root: string;
    /** the loader's checks on a staged folder: why it can't load, or null; may throw (its code runs) */
    inspect: (dir: string, manifest: PluginManifest) => string | null | Promise<string | null>;
    /** why this PC can't take the plugin, whatever its bytes (PLUGINS-38), or null */
    pcProblem: (manifest: PluginManifest) => string | null;
    reload: () => Promise<void>;
    loaded: () => ReadonlyArray<{ manifest: PluginManifest; dir: string }>;
    /** saves a state and remembers it */
    write: (state: InstallState) => void;
    /** remembers what is saved, after a settle changed it */
    resync: () => void;
}

/* what this PC can't take, whatever the zip: no plugin code runs, so no mark is needed yet */
function checkPc(deps: SwapDeps, manifest: PluginManifest): void {
    const { id, version } = manifest;
    const pc = deps.pcProblem(manifest);
    if (pc) {
        log("%s %s can't be taken here: %s", id, version, pc);
        throw new RejectedVersion({ kind: 'checks', version, detail: pc, id, ofBytes: false });
    }
}

/* the version in use: the record's while its folder is there; the folder's own manifest when there
 * is no record (PLUGINS-45), so a refused check puts it back and doesn't delete it; none when the
 * folder is gone (PLUGINS-42). A folder whose manifest can't be read is refused, never replaced:
 * nothing would say which version to put back. */
function workingVersion(root: string, id: string, recorded: string | null): string | null {
    const dir = currentDir(root, id);
    if (!fs.existsSync(dir)) return null;
    if (recorded !== null) return recorded;
    const read = readPluginManifest(dir);
    guard('manifest' in read, () => `${id} has a folder that can't be read, so it isn't replaced`);
    return read.manifest.version;
}

/* the loader's checks on the staged folder, which run the plugin's code: after the mark, for a
 * plugin that stops the process there is settled by the next start (PLUGINS-40) */
async function checkStaged(
    deps: SwapDeps,
    staged: string,
    manifest: PluginManifest,
): Promise<void> {
    const { id, version } = manifest;
    let problem: string | null;
    try {
        problem = await deps.inspect(staged, manifest);
    } catch (e) {
        /* Reported: the thread that runs the check failed, which says nothing of the zip's bytes, so
         * its hash is not marked and the next check may try it again (PLUGINLOAD-46) */
        if (e instanceof ThreadFailure) {
            log("%s %s: the checks couldn't be run: %s", id, version, e.message);
            throw new RejectedVersion({
                kind: 'unchecked',
                version,
                detail: e.message,
                id,
                ofBytes: false,
            });
        }
        /* Reported: a failed check, in the core's words at the plugin; what the plugin's code
         * threw goes to the log only (PLUGINS-35) */
        log('%s %s threw while it was checked: %s', id, version, errorText(e));
        throw new RejectedVersion({
            kind: 'checks',
            version,
            detail: errorText(e),
            id,
            ofBytes: true,
        });
    }
    if (problem) {
        log("%s %s can't load: %s", id, version, problem);
        throw new RejectedVersion({ kind: 'checks', version, detail: problem, id, ofBytes: true });
    }
}

/** What is left to do after a failure between the mark and the record: settle, so the working
 * version is in use again, and load it. If it can't be settled the mark stays, and the next
 * operation or start settles it (PLUGINS-32, 33). */
async function settleAfterFailure(deps: SwapDeps): Promise<void> {
    try {
        settleInstall(deps.root, { recordFailure: false });
        deps.resync();
        await deps.reload();
    } catch (e) {
        /* Recovered: the mark is still there (or the reload failed once more), so the next
         * operation refuses until it is settled, and the next start settles it */
        log('settling after a failed install: %s', errorText(e));
        deps.resync();
    }
}

/**
 * Makes the staged folder the version in use and loads it (PLUGINS-09, 30 to 32, 40). In order: what
 * this PC can take; the stale working copy goes (no mark yet, so it is stale); the mark; the
 * plugin's checks; the swap; the reload; `commit`, which may refuse the install first and writes the record and the end of the mark in one write; and only then
 * the working copy is deleted. A failure from the mark on is settled before it is thrown.
 */
export async function swapAndLoad(
    deps: SwapDeps,
    job: {
        before: InstallState;
        staged: string;
        manifest: PluginManifest;
        working: string | null;
        sha256: string;
        commit: () => void;
    },
): Promise<void> {
    const { manifest } = job;
    const { id, version } = manifest;
    checkPc(deps, manifest);
    /* a recorded version with no folder isn't a working version: a failure then leaves nothing
     * of the new one, rather than the new one beside a record of an older one (PLUGINS-42) */
    const working = workingVersion(deps.root, id, job.working);
    dropWorkingCopy(deps.root, id);
    try {
        /* the mark first, before any of the plugin's code runs: a crash while it is checked or
         * while the new one loads leaves it for the next start (PLUGINS-40). The zip's hash joins it
         * once the check passed: the check runs on a thread, and a stop of the service in the middle of
         * it is no verdict about the zip (PLUGINLOAD-46) */
        const marked = { id, working, next: version };
        deps.write({ ...job.before, loading: { ...marked, sha256: null } });
        await checkStaged(deps, job.staged, manifest);
        deps.write({ ...job.before, loading: { ...marked, sha256: job.sha256 } });
        /* whether a working copy was kept isn't needed: settling finds it by its folder */
        void swapIn(deps.root, job.staged, id, { keep: working !== null });
        try {
            await deps.reload();
        } catch (e) {
            log('%s %s: the reload threw: %s', id, version, errorText(e));
            throw new RejectedVersion({
                kind: 'load',
                version,
                detail: errorText(e),
                id,
                ofBytes: true,
            });
        }
        if (!loadedFrom(deps.loaded(), deps.root, manifest)) {
            throw new RejectedVersion({
                kind: 'load',
                version,
                detail: 'the reload did not load it',
                id,
                ofBytes: true,
            });
        }
        job.commit();
    } catch (e) {
        await settleAfterFailure(deps);
        throw e;
    }
    try {
        dropWorkingCopy(deps.root, id);
    } catch (e) {
        /* Recovered: the install is done and recorded; the next start deletes the leftover */
        log('%s: the working copy was not deleted: %s', id, errorText(e));
    }
}
