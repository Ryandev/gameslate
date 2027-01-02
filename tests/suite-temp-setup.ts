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
export const SUITE_TEMP_MARK = /^gs-suite-\d+-\d+$/;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Removes the marked folders in `parent` that are older than a day; returns their names. */
export function clearStaleSuiteFolders(parent: string, nowMs: number): string[] {
    const cleared: string[] = [];
    for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
        /* a real folder only: a symlink is never followed out of the temp folder */
        if (!entry.isDirectory() || !SUITE_TEMP_MARK.test(entry.name)) continue;
        const folder = path.join(parent, entry.name);
        if (nowMs - fs.lstatSync(folder).mtimeMs <= DAY_MS) continue;
        fs.rmSync(folder, { recursive: true, force: true });
        cleared.push(entry.name);
    }
    return cleared;
}

export default function setup(): () => void {
    const parent = os.tmpdir();
    clearStaleSuiteFolders(parent, Date.now());
    const marked = path.join(parent, `gs-suite-${process.pid}-${Date.now()}`);
    fs.mkdirSync(marked);
    /* os.tmpdir() reads TMPDIR on Linux and macOS, TEMP and TMP on Windows; workers and the children
     * a test spawns inherit the environment as it is when they start, after this setup */
    const before = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
    process.env.TMPDIR = marked;
    process.env.TEMP = marked;
    process.env.TMP = marked;
    return () => {
        fs.rmSync(marked, { recursive: true, force: true });
        for (const [key, value] of Object.entries(before))
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
    };
}
