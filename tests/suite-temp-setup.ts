import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/*
 * One temporary folder per test run (REMOTE-43): every test's own `mkdtemp` under `os.tmpdir()` lands
 * inside it, and the teardown removes it whole, on a pass and on a failure. A killed run leaves its
 * folder, which the next run clears once it is a day old (REMOTE-44). Why: from 2026-12-24 to
 * 2027-01-02 the suite left 174,664 folders (15.3 GB) in the machine's temp folder (#1548).
 */

/** The mark of a folder this suite made: the prefix, the run's pid and its start in milliseconds. */
export const SUITE_TEMP_MARK = /^gs-suite-\d+-[0-9a-z]+$/;

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a folder was last changed, or undefined when another run removed it since the listing. */
function modifiedAt(folder: string): number | undefined {
    try {
        return fs.lstatSync(folder).mtimeMs;
    } catch (error) {
        /* Recovered: a run that started with this one cleared the folder first; only that is skipped. */
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
        throw error;
    }
}

/** Removes the marked folders in `parent` that are older than a day; returns their names. */
export function clearStaleSuiteFolders(parent: string, nowMs: number): string[] {
    const cleared: string[] = [];
    for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
        /* a real folder only: a symlink is never followed out of the temp folder */
        if (!entry.isDirectory() || !SUITE_TEMP_MARK.test(entry.name)) continue;
        const folder = path.join(parent, entry.name);
        const modifiedMs = modifiedAt(folder);
        if (modifiedMs === undefined || nowMs - modifiedMs <= DAY_MS) continue;
        removeRunFolder(folder);
        if (!fs.existsSync(folder)) cleared.push(entry.name);
    }
    return cleared;
}

/*
 * Windows refuses to remove a file a process still holds open, for a moment after that process ends (EPERM,
 * EBUSY): try again a few times. A folder still held after that is left for the next run, which clears it
 * once it is a day old (REMOTE-44), and one line says so: a run that passed does not fail on its own cleanup.
 */
export function removeRunFolder(folder: string): void {
    try {
        fs.rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    } catch (error) {
        /* Recovered: the next run clears the marked folder once it is a day old; a line says which one stayed. */
        console.warn(
            `the suite's temporary folder ${folder} could not be removed yet (a test left a file it cannot remove, or still holds one open): ${String(error)}`,
        );
    }
}

export default function setup(): () => void {
    const parent = os.tmpdir();
    clearStaleSuiteFolders(parent, Date.now());
    const marked = path.join(parent, `gs-suite-${process.pid}-${Date.now().toString(36)}`);
    fs.mkdirSync(marked);
    /* os.tmpdir() reads TMPDIR on Linux and macOS, TEMP and TMP on Windows; workers and the children
     * a test spawns inherit the environment as it is when they start, after this setup */
    const before = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
    process.env.TMPDIR = marked;
    process.env.TEMP = marked;
    process.env.TMP = marked;
    return () => {
        removeRunFolder(marked);
        for (const [key, value] of Object.entries(before))
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
    };
}
