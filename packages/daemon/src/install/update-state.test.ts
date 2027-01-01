import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from '../testing/install-harness.js';
import { STATE_FILE, writeInstallState, NOTHING_INSTALLED } from './install-state.js';
import {
    NEVER_CHECKED,
    readUpdateState,
    UPDATE_STATE_FILE,
    writeUpdateState,
} from './update-state.js';

describe('the daily check: the record of the last update check', () => {
    it('reads as never checked with no file, and reads back what was saved', () => {
        expect(readUpdateState(root)).toEqual(NEVER_CHECKED);
        const saved = { lastCheckAt: 7, lastSuccessAt: 5, lastFailure: 'unreadable' as const };
        writeUpdateState(root, saved);
        expect(readUpdateState(root)).toEqual(saved);
    });

    it('reads a file that is not a record as never checked, so a check is due again', () => {
        fs.writeFileSync(path.join(root, UPDATE_STATE_FILE), '{"lastFailure":"a server said so"}');
        expect(readUpdateState(root)).toEqual(NEVER_CHECKED);
        fs.writeFileSync(path.join(root, UPDATE_STATE_FILE), 'not json');
        expect(readUpdateState(root)).toEqual(NEVER_CHECKED);
    });

    it('the daily check: lives in a file of its own, leaving installed.json as an older Mabel reads it', () => {
        writeInstallState(root, NOTHING_INSTALLED);
        const before = fs.readFileSync(path.join(root, STATE_FILE), 'utf8');
        writeUpdateState(root, { lastCheckAt: 1, lastSuccessAt: 1, lastFailure: null });
        expect(fs.readFileSync(path.join(root, STATE_FILE), 'utf8')).toBe(before);
        expect(UPDATE_STATE_FILE).not.toBe(STATE_FILE);
    });
});
