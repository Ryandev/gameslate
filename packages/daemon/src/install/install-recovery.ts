import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { replaceFile } from '../config/replace-file.js';
import { endCheck, stoppedTwice } from './check-stops.js';
import { rejectionText } from './install-rejected.js';
import { readInstallState, writeInstallState } from './install-state.js';
import { currentDir, WORKING_SUBDIR, workingDir } from './install-files.js';

const log = createDebug('mabel:install');

/* the folder an older core kept the version before an update in, for a rollback that is gone */
const LEGACY_KEPT_SUBDIR = 'previous';

/**
 * Settles an install that did not finish (PLUGINS-30): with a mark in `installed.json`, if
 * `working/<id>` exists it becomes `plugins/<id>`; when the mark says there was no working version,
 * `plugins/<id>` goes; only then is the mark cleared. Safe to run twice (a second run finds no
 * mark). It runs where an install fails, before every operation that finds a mark, and as the
 * daemon starts: nothing else clears a mark or deletes `working/<id>`, but an install's success
 * path after its record is saved. Throws when it can't (a folder in use, a damaged record), with
 * the mark still there.
 *
 * `recordFailure`: the mark's zip stopped the process while it loaded, so its hash is recorded
 * with the fixed words (PLUGINS-39). The installer records its own failures itself.
 */
export function settleInstall(root: string, how: { recordFailure: boolean }): void {
    const state = readInstallState(root);
    const mark = state.loading;
    if (mark === null) return;
    const current = currentDir(root, mark.id);
    const working = workingDir(root, mark.id);
    if (mark.working === null) {
        fs.rmSync(current, { recursive: true, force: true });
    } else if (fs.existsSync(working)) {
        fs.rmSync(current, { recursive: true, force: true });
        replaceFile(working, current);
    }
    /* else: the swap hadn't begun, and the working copy is the one in use */
    /* a mark with no hash is a check the process stopped in: the second such stop for the same zip is a verdict
     * (PLUGINLOAD-51), the first is not */
    const failedSha = how.recordFailure
        ? (mark.sha256 ?? stoppedTwice(root, { id: mark.id, version: mark.next }))
        : null;
    const entry = Object.hasOwn(state.plugins, mark.id) ? state.plugins[mark.id] : undefined;
    const record = failedSha !== null && entry !== undefined;
    const plugins = record
        ? {
              ...state.plugins,
              [mark.id]: {
                  ...entry,
                  failedSha256: failedSha,
                  checkError: rejectionText({ kind: 'load', version: mark.next }, mark.working),
              },
          }
        : state.plugins;
    /* a first install has no record to keep the mark at: a wanted entry keeps it, so the start
     * doesn't fetch and run the same zip again (PLUGINS-64) */
    const wantedEntry = Object.hasOwn(state.wanted, mark.id) ? state.wanted[mark.id] : undefined;
    const wanted =
        failedSha !== null && entry === undefined && wantedEntry
            ? {
                  ...state.wanted,
                  [mark.id]: {
                      ...wantedEntry,
                      failedSha256: failedSha,
                      reason: rejectionText({ kind: 'load', version: mark.next }, mark.working),
                  },
              }
            : state.wanted;
    log('%s: %s unfinished; %s is in use', mark.id, mark.next, mark.working);
    writeInstallState(root, { ...state, plugins, wanted, loading: null });
    /* a zip recorded as failed is not checked again, so its count has no more to say */
    if (failedSha !== null) endCheck(root, mark.id);
}

/**
 * Run as the daemon starts, before any plugin loads (PLUGINS-34). It never stops the start: a
 * damaged record touches no folder, and a plugin that couldn't be settled is returned in
 * `unsettled`, so it isn't loaded this time. A start that finds another Mabel on the port
 * (`portFree: false`) settles nothing, for that one may be mid-install. With no mark left, any
 * working copy from an install that finished is deleted, and the folder an older core kept.
 */
export function settleAtStart(
    root: string,
    where: { portFree: boolean } = { portFree: true },
): { unsettled: ReadonlySet<string> } {
    const unsettled = new Set<string>();
    if (!where.portFree) {
        log('another Mabel holds the port: no install is settled');
        return { unsettled };
    }
    let marked: string | null = null;
    try {
        marked = readInstallState(root).loading?.id ?? null;
        settleInstall(root, { recordFailure: true });
        marked = null;
        fs.rmSync(path.join(root, LEGACY_KEPT_SUBDIR), { recursive: true, force: true });
        fs.rmSync(path.join(root, WORKING_SUBDIR), { recursive: true, force: true });
    } catch (e) {
        /* Recovered: Mabel starts without it. A damaged record is said by the installer and
         * touches no folder; a plugin whose folder is in use isn't loaded this time, and the next
         * start settles it again */
        log('settling an install failed: %s', e instanceof Error ? e.message : String(e));
        if (marked !== null) unsettled.add(marked);
    }
    return { unsettled };
}
