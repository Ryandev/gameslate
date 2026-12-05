import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseExtractArgs } from './extract-cli.js';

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

    it('takes an output folder on its own, leaving the inputs to the offered folder', () => {
        expect(parseExtractArgs(['--out-dir', '/tmp/out'])).toEqual({
            inputs: [],
            pick: 'folder',
            outDir: '/tmp/out',
        });
        expect(parseExtractArgs([])).toMatch(/usage/);
    });
});
