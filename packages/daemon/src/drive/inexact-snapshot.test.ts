import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type InexactPlay, readInexact, recordInexact } from './inexact-snapshot.js';

describe('marking snapshots that replay the movie inexactly', () => {
    let root = '';
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    function snapshotDir(marker?: string): string {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'tas-inexact-'));
        const dir = path.join(root, '000500');
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'core.state'), 'state');
        if (marker !== undefined) fs.writeFileSync(path.join(dir, 'inexact.json'), marker);
        return dir;
    }

    const marked: InexactPlay = { clamped: 2, oppositeC: 1, firstFrames: [30, 31, 40] };

    it.each<{
        name: string;
        prior: InexactPlay | null;
        clamped: number[];
        oppositeC: number[];
        written: InexactPlay | null;
    }>([
        {
            name: 'a play with clamped frames',
            prior: null,
            clamped: [12, 7],
            oppositeC: [],
            written: { clamped: 2, oppositeC: 0, firstFrames: [7, 12] },
        },
        {
            name: 'a play with opposite C frames sent as neither',
            prior: null,
            clamped: [],
            oppositeC: [9],
            written: { clamped: 0, oppositeC: 1, firstFrames: [9] },
        },
        {
            name: 'an exact play',
            prior: null,
            clamped: [],
            oppositeC: [],
            written: null,
        },
        {
            name: 'an exact play resumed from a marked snapshot',
            prior: marked,
            clamped: [],
            oppositeC: [],
            written: marked,
        },
        {
            name: 'a lossy play resumed from a marked snapshot',
            prior: marked,
            clamped: [600, 601, 602, 603],
            oppositeC: [610],
            written: { clamped: 6, oppositeC: 2, firstFrames: [30, 31, 40, 600, 601] },
        },
    ])('$name', ({ prior, clamped, oppositeC, written }) => {
        const dir = snapshotDir();
        expect(recordInexact(dir, prior, clamped, oppositeC)).toEqual(written);
        expect(readInexact(dir)).toEqual(written);
        expect(fs.existsSync(path.join(dir, 'inexact.json'))).toBe(written !== null);
    });

    it('drops a stale marker when an exact play files over the snapshot', () => {
        const dir = snapshotDir(JSON.stringify(marked));
        recordInexact(dir, null, [], []);
        expect(fs.existsSync(path.join(dir, 'inexact.json'))).toBe(false);
    });

    it('refuses a malformed marker rather than reading it as exact', () => {
        const dir = snapshotDir(JSON.stringify({ clamped: -1 }));
        expect(() => readInexact(dir)).toThrow(/inexact\.json is malformed/);
    });
});
