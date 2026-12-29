import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { replaceFile } from '../config/replace-file.js';
import { readInstallState, writeInstallState } from './install-state.js';
import { currentDir, WORKING_SUBDIR, workingDir } from './install-files.js';

const log = createDebug('gameslate:install');

/* the folder an older core kept the version before an update in, for a rollback that is gone */
const LEGACY_KEPT_SUBDIR = 'previous';

/**
 * Run once as the daemon starts, before any plugin loads (PLUGINS-09). An install that was loading
 * a new version when the process died left its mark in `installed.json`: the working copy goes
 * back and the new one is dropped, so the plugin the player had still runs. With no mark, any
 * working copy left over from an install that finished is deleted.
 */
export function recoverInterruptedInstall(root: string): void {
    fs.rmSync(path.join(root, LEGACY_KEPT_SUBDIR), { recursive: true, force: true });
    const state = readInstallState(root);
    const mark = state.loading;
    if (mark === null) {
        fs.rmSync(path.join(root, WORKING_SUBDIR), { recursive: true, force: true });
        return;
    }
    const working = workingDir(root, mark.id);
    if (mark.working === null) {
        fs.rmSync(currentDir(root, mark.id), { recursive: true, force: true });
    } else if (fs.existsSync(working)) {
        fs.rmSync(currentDir(root, mark.id), { recursive: true, force: true });
        replaceFile(working, currentDir(root, mark.id));
    }
    /* else: the swap hadn't begun, and the working copy is the one in use */
    log('%s: a restart found %s unfinished; %s is in use', mark.id, mark.next, mark.working);
    writeInstallState(root, { ...state, loading: null });
}
