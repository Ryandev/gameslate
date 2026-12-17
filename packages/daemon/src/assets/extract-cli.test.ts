import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { declaredExtensions, exitCodeOf, parseExtractArgs } from './extract-cli.js';
import { MAX_INPUT_FILE_BYTES } from '../input-folders.js';

describe('parseExtractArgs', () => {
    /* Review fix: an empty or mistyped folder fell through to the plugin's offered folder. */
    it('refuses a folder with no files instead of building from somewhere else', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-'));
        expect(parseExtractArgs(['--input-dir', dir])).toBe(`no files in ${dir}`);
        expect(parseExtractArgs(['--input-dir', path.join(dir, 'typo')])).toMatch(/no files in/);
        fs.writeFileSync(path.join(dir, 'game.o2r'), '');
        expect(parseExtractArgs(['--input-dir', dir])).toMatchObject({
            inputs: [path.join(dir, 'game.o2r')],
            pick: 'folder',
        });
    });

    /* review 2026-12-13: a folder over a limit died with a stack trace */
    it('SETTINGS-52: says in one line why a folder over a limit is refused', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-'));
        try {
            fs.writeFileSync(path.join(dir, 'disk.img'), '');
            fs.truncateSync(path.join(dir, 'disk.img'), MAX_INPUT_FILE_BYTES + 1);
            expect(parseExtractArgs(['--input-dir', dir])).toBe(
                `${dir} disk.img is over 4 GiB, too big for a plugin that declares no file types (declaring them in its manifest raises the limit to 64 GiB)`,
            );
            /* the game's declared types: only those, up to 64 GiB */
            expect(parseExtractArgs(['--input-dir', dir], [], ['.img'])).toMatchObject({
                inputs: [path.join(dir, 'disk.img')],
            });
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('SETTINGS-52: takes the types the game declares only when every location declares some', () => {
        const at = (extensions?: string[]) => ({
            label: 'L',
            folders: ['~/g'],
            ...(extensions ? { extensions } : {}),
        });
        expect(declaredExtensions([at(['.o2r', '.json']), at(['.z64', '.o2r'])])).toEqual([
            '.o2r',
            '.json',
            '.z64',
        ]);
        expect(declaredExtensions([at(['.o2r']), at()])).toBeUndefined();
        expect(declaredExtensions([])).toBeUndefined();
    });

    it('takes an output folder on its own, leaving the inputs to the offered folder', () => {
        expect(parseExtractArgs(['--out-dir', '/tmp/out'])).toEqual({
            inputs: [],
            pick: 'folder',
            outDir: '/tmp/out',
        });
        expect(parseExtractArgs([])).toMatch(/usage/);
    });
});

describe('exitCodeOf', () => {
    /* Regression (2026-12-06): Freedoom 2's first build failed 2 of 33 assets and exited 0. */
    it('is 0 only when every asset was built or up to date, and there was one', () => {
        const run = {
            built: 31,
            upToDate: 2,
            failed: 0,
            cancelled: false,
            undeclaredPinCategories: [],
        };
        expect(exitCodeOf(run)).toBe(0);
        expect(exitCodeOf({ ...run, failed: 2 })).toBe(1);
        expect(exitCodeOf({ ...run, cancelled: true })).toBe(1);
        expect(
            exitCodeOf({
                built: 0,
                upToDate: 0,
                failed: 0,
                cancelled: false,
                undeclaredPinCategories: [],
            }),
        ).toBe(1);
    });

    /* the map is written, but a plugin author's build check must hear about it (pin-categories.ts) */
    it('is 1 when the pins name a category the pack does not declare', () => {
        const run = { built: 1, upToDate: 0, failed: 0, cancelled: false };
        expect(exitCodeOf({ ...run, undeclaredPinCategories: [] })).toBe(0);
        const line = 'g: 1 pin in category "x"';
        expect(exitCodeOf({ ...run, undeclaredPinCategories: [{ from: 'current', line }] })).toBe(
            1,
        );
        /* an earlier build's map: reported, but not the current plugin's doing */
        const earlier = { from: 'earlier build' as const, line };
        expect(exitCodeOf({ ...run, undeclaredPinCategories: [earlier] })).toBe(0);
    });
});
