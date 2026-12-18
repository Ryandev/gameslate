import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeRunFolder } from '../tools/check-windows-launcher.mjs';

/*
 * The launcher check (tools/check-windows-launcher.mjs, run on Windows by CI) makes a tester
 * folder with an 87 MB GameSlate.exe for each case. Its run folder goes when the run passes and
 * stays, to look at, when it fails. Why: until 2026-12-18 nothing removed them, and the laptop it
 * ran on during the tray work held 10 GB of them.
 */
const made: string[] = [];
afterEach(() => {
    for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-run-test-'));
    made.push(dir);
    return dir;
}

describe('makeRunFolder', () => {
    it('keeps every tester folder of a run inside its one run folder', () => {
        const run = makeRunFolder(tmp());
        const a = run.folder();
        const b = run.folder();
        expect(a).not.toBe(b);
        expect(path.dirname(a)).toBe(run.root);
        expect(path.dirname(b)).toBe(run.root);
    });

    it('removes the run folder, and what is in it, when the run passed', () => {
        const run = makeRunFolder(tmp());
        fs.writeFileSync(path.join(run.folder(), 'GameSlate.exe'), 'x');
        run.finish(true);
        expect(fs.existsSync(run.root)).toBe(false);
    });

    it('keeps it when the run failed', () => {
        const run = makeRunFolder(tmp());
        const top = run.folder();
        fs.writeFileSync(path.join(top, 'GameSlate.exe'), 'x');
        run.finish(false);
        expect(fs.existsSync(path.join(top, 'GameSlate.exe'))).toBe(true);
    });
});
