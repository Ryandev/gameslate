import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { frameDir, platformOfSeries, ramFileOf } from '../common/snapshot-series.js';
import { N64_OLD_RAM_FORMATS } from './n64-snapshots.js';

describe('N64 snapshots on disk', () => {
    let root = '';
    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'mabelguide-n64-series-'));
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it("reads a run's rdram.bin as big-endian N64 RAM", () => {
        const dir = frameDir(root, 1);
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'rdram.bin'), Buffer.alloc(4));
        expect(ramFileOf(dir, N64_OLD_RAM_FORMATS)).toEqual({
            file: path.join(dir, 'rdram.bin'),
            layout: { platform: 'n64', byteOrder: 'big' },
        });
        expect(platformOfSeries(root, N64_OLD_RAM_FORMATS)).toBe('n64');
    });
});
