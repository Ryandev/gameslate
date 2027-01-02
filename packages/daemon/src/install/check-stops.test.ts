import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
    beginCheck,
    CHECK_STOPS_FILE,
    endCheck,
    MAX_STOP_ENTRIES,
    stoppedTwice,
} from './check-stops.js';

/* The count of checks a stop of the service cut off (PLUGINLOAD-51), in a file of its own beside `installed.json`. */

let root = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-check-stops-'));
});
afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
});

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);
const file = () => path.join(root, CHECK_STOPS_FILE);
const StopsFile = z.object({ checks: z.record(z.unknown()) });

describe('PLUGINLOAD-51: the checks a stop cut off are counted by hash', () => {
    it('PLUGINLOAD-51: one check begun and never ended is no verdict; the same hash begun again and cut off again is', () => {
        beginCheck(root, { id: 'demo', version: '1.1.0', sha256: SHA_A });
        expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBeNull();
        beginCheck(root, { id: 'demo', version: '1.1.0', sha256: SHA_A });
        expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBe(SHA_A);
    });

    it('PLUGINLOAD-51: another hash or version for the plugin starts the count over, and the count is asked for its own version', () => {
        beginCheck(root, { id: 'demo', version: '1.1.0', sha256: SHA_A });
        beginCheck(root, { id: 'demo', version: '1.1.0', sha256: SHA_B });
        expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBeNull();
        beginCheck(root, { id: 'demo', version: '1.1.0', sha256: SHA_B });
        expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBe(SHA_B);
        expect(stoppedTwice(root, { id: 'demo', version: '1.2.0' })).toBeNull();
        beginCheck(root, { id: 'demo', version: '1.2.0', sha256: SHA_B });
        expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBeNull();
    });

    it('PLUGINLOAD-51: a check that ended, whatever it came to, clears its count, and another plugin’s is kept', () => {
        beginCheck(root, { id: 'demo', version: '1.1.0', sha256: SHA_A });
        beginCheck(root, { id: 'other', version: '1.1.0', sha256: SHA_A });
        endCheck(root, 'demo');
        beginCheck(root, { id: 'demo', version: '1.1.0', sha256: SHA_A });
        expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBeNull();
        beginCheck(root, { id: 'other', version: '1.1.0', sha256: SHA_A });
        expect(stoppedTwice(root, { id: 'other', version: '1.1.0' })).toBe(SHA_A);
    });

    it('PLUGINLOAD-51: no file, a file that is not JSON, and one of the wrong shape or too large each count as no stops', () => {
        expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBeNull();
        for (const bad of [
            'not json {',
            '{"checks":{"demo":{"version":"1.1.0","sha256":"x","begun":9}}}',
            '{"checks":[]}',
            ' '.repeat(200_000),
        ]) {
            fs.writeFileSync(file(), bad);
            expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBeNull();
            /* a check begun over it counts from one, and the file is whole again */
            beginCheck(root, { id: 'demo', version: '1.1.0', sha256: SHA_A });
            expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBeNull();
            beginCheck(root, { id: 'demo', version: '1.1.0', sha256: SHA_A });
            expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBe(SHA_A);
            endCheck(root, 'demo');
        }
    });

    it('PLUGINLOAD-51: a file that cannot be read at all counts as no stops, and a check can still be begun', () => {
        /* a folder where the file should be: it exists, and reading it fails with the system's own error */
        fs.mkdirSync(file());
        expect(stoppedTwice(root, { id: 'demo', version: '1.1.0' })).toBeNull();
        expect(() => endCheck(root, 'demo')).not.toThrow();
    });

    it('PLUGINLOAD-51: the file keeps at most the newest 100 plugins, written whole, with no temporary file left', () => {
        for (let count = 0; count < MAX_STOP_ENTRIES + 20; count++) {
            beginCheck(root, { id: `plugin-${count}`, version: '1.0.0', sha256: SHA_A });
        }
        const kept = StopsFile.parse(JSON.parse(fs.readFileSync(file(), 'utf8'))).checks;
        expect(Object.keys(kept)).toHaveLength(MAX_STOP_ENTRIES);
        expect(kept['plugin-0']).toBeUndefined();
        expect(kept[`plugin-${MAX_STOP_ENTRIES + 19}`]).toBeDefined();
        expect(fs.readdirSync(root)).toEqual([CHECK_STOPS_FILE]);
    });
});
