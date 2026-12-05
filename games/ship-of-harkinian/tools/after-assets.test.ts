import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { OOT_LOC_MAP, writeCheckNotesAfterAssets } from './after-assets.js';
import { readLocMapJson } from './notes.js';

const FIXTURE = fileURLToPath(new URL('../fixtures/soh-tiny', import.meta.url));
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'after-assets-'));

describe('writeCheckNotesAfterAssets', () => {
    it('writes the same check-notes.json the Python extractor did', async () => {
        const outDir = tmp();
        await writeCheckNotesAfterAssets(
            { outDir },
            { sohSrc: FIXTURE, locMap: readLocMapJson(path.join(FIXTURE, 'locmap.json')) },
        );
        expect(readFileSync(path.join(outDir, 'check-notes.json'), 'utf8')).toBe(
            readFileSync(path.join(FIXTURE, 'check-notes.golden.txt'), 'utf8'),
        );
    });

    it('reports a broken source and keeps the assets', async () => {
        const outDir = tmp();
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        await expect(
            writeCheckNotesAfterAssets({ outDir }, { sohSrc: path.join(outDir, 'nope') }),
        ).resolves.toBeUndefined();
        expect(log).toHaveBeenCalledWith(expect.stringMatching(/^\[check-notes\] Skipped: /));
        expect(existsSync(path.join(outDir, 'check-notes.json'))).toBe(false);
        log.mockRestore();
    });

    it('maps every registry location the renderer draws, in its order', () => {
        expect(OOT_LOC_MAP.get('deku_tree')).toBe('ydan_scene');
        expect([...OOT_LOC_MAP.keys()][0]).toBe('deku_tree');
    });
});
