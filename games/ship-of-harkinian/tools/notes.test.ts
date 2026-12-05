/*
 * End to end over hand-written fixtures in SoH's shape (fixtures/soh-tiny). The golden file was
 * written by tools/oot_check_notes.py from the same fixtures, so this pins byte-identical output.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readLocMapJson, writeCheckNotes } from './notes.js';

const FIXTURE = fileURLToPath(new URL('../fixtures/soh-tiny', import.meta.url));

describe('writeCheckNotes', () => {
    it('matches the Python output byte for byte', async () => {
        const outDir = mkdtempSync(path.join(os.tmpdir(), 'check-notes-'));
        const file = await writeCheckNotes({
            outDir,
            locMap: readLocMapJson(path.join(FIXTURE, 'locmap.json')),
            cacheRoot: path.join(outDir, 'unused-cache'),
            sohSrc: FIXTURE,
        });
        expect(file).toBe(path.join(outDir, 'check-notes.json'));
        expect(readFileSync(path.join(outDir, 'check-notes.json'), 'utf8')).toBe(
            readFileSync(path.join(FIXTURE, 'check-notes.golden.txt'), 'utf8'),
        );
    });

    it('returns undefined without a source when fetching is not allowed', async () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'check-notes-'));
        const opts = { outDir: dir, locMap: new Map(), cacheRoot: dir, allowFetch: false };
        expect(await writeCheckNotes(opts)).toBeUndefined();
    });
});

describe('loc maps', () => {
    it('rejects loc-map JSON whose key order JavaScript would change', () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'check-notes-'));
        const file = path.join(dir, 'map.json');
        writeFileSync(file, '{"b": "x", "7": "y"}');
        expect(() => readLocMapJson(file)).toThrow(/integer-like/);
        writeFileSync(file, '{"b": 1}');
        expect(() => readLocMapJson(file)).toThrow();
    });
});
