import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { readMapsBuilt, recordRun } from './build-record.js';

let dir = '';
beforeEach(() => {
    dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-record-')), 'g');
});

const at = (iso: string) => new Date(iso);
const GOOD = '2026-12-06T14:02:00.000Z';
const LATER = '2026-12-06T15:00:00.000Z';

/* manifest.json is rewritten by every run, cancelled and failed ones too: its time read "Maps
 * built" for a cancelled first build, and moved to a failed run's time over a good build's */
describe('recordRun and readMapsBuilt', () => {
    it('reads none with no folder, or before a first run', () => {
        expect(readMapsBuilt(dir)).toEqual({ state: 'none' });
        fs.mkdirSync(dir);
        expect(readMapsBuilt(dir)).toEqual({ state: 'none' });
    });

    it.each(['failed', 'cancelled'] as const)('reads none after a %s first run', outcome => {
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
        recordRun(dir, { outcome, built: 3 }, at(GOOD));
        expect(readMapsBuilt(dir)).toEqual({ state: 'none' });
    });

    it.each(['failed', 'cancelled'] as const)(
        "keeps a good build's time after a %s run",
        outcome => {
            fs.mkdirSync(dir);
            recordRun(dir, { outcome: 'done', built: 3 }, at(GOOD));
            recordRun(dir, { outcome, built: 2 }, at(LATER));
            expect(readMapsBuilt(dir)).toEqual({ state: 'built', at: GOOD });
        },
    );

    it('moves the time for a run that built something, not for one that found all up to date', () => {
        fs.mkdirSync(dir);
        recordRun(dir, { outcome: 'done', built: 3 }, at(GOOD));
        recordRun(dir, { outcome: 'done', built: 0 }, at(LATER));
        expect(readMapsBuilt(dir)).toEqual({ state: 'built', at: GOOD });
        recordRun(dir, { outcome: 'done', built: 1 }, at(LATER));
        expect(readMapsBuilt(dir)).toEqual({ state: 'built', at: LATER });
    });

    it('records an all-up-to-date run when no earlier whole run was recorded', () => {
        fs.mkdirSync(dir);
        recordRun(dir, { outcome: 'done', built: 0 }, at(GOOD));
        expect(readMapsBuilt(dir)).toEqual({ state: 'built', at: GOOD });
    });

    it('leaves a build from before runs were recorded unknown, not "not built"', () => {
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
        expect(readMapsBuilt(dir)).toEqual({
            state: 'unknown',
            reason: 'built before build times were recorded',
        });
    });

    it('leaves it unknown, with the reason, when the folder or the record cannot be read', () => {
        fs.writeFileSync(dir, 'not a folder');
        expect(readMapsBuilt(dir)).toMatchObject({
            state: 'unknown',
            reason: expect.stringContaining('ENOTDIR'),
        });
        fs.rmSync(dir);
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, '.last-build.json'), '{"schemaVersion": 9}');
        expect(readMapsBuilt(dir)).toMatchObject({ state: 'unknown' });
    });
});
