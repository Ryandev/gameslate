import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readLastCheck, writeLastCheck } from './last-check.js';

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-last-check-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const file = () => path.join(dir, 'plugin-list-last-check.json');

describe('the last check of the plugin list, in a file of its own (PLUGINS-17)', () => {
    it('PLUGINS-17: none before the first check, then what was written, in a file that is not the list state', () => {
        expect(readLastCheck(dir)).toEqual({ kind: 'none' });
        expect(writeLastCheck(dir, { at: 5, outcome: 'refused', reason: 'list-signature' })).toBe(
            'written',
        );
        expect(readLastCheck(dir)).toEqual({
            kind: 'read',
            check: { at: 5, outcome: 'refused', reason: 'list-signature' },
        });
        expect(fs.existsSync(path.join(dir, 'plugin-list-state.json'))).toBe(false);
        expect(Object.keys(JSON.parse(fs.readFileSync(file(), 'utf8')) as object).sort()).toEqual([
            'at',
            'format',
            'outcome',
            'reason',
        ]);
    });

    it.each([
        ['not JSON', 'not json'],
        ['another shape', JSON.stringify({ format: 1, at: 'yesterday' })],
        [
            'an outcome we do not know',
            JSON.stringify({ format: 1, at: 1, outcome: 'x', reason: null }),
        ],
        [
            'a reason that is text of another kind',
            JSON.stringify({ format: 1, at: 1, outcome: 'refused', reason: '<b>hi</b>' }),
        ],
    ])('PLUGINS-17: a damaged file (%s) is an outcome, not a throw', (_name, text) => {
        fs.writeFileSync(file(), text);
        expect(readLastCheck(dir)).toEqual({ kind: 'damaged' });
    });

    it('PLUGINS-17: a file that cannot be opened is damaged, and a good write replaces a damaged file', () => {
        fs.mkdirSync(file());
        expect(readLastCheck(dir)).toEqual({ kind: 'damaged' });
        fs.rmdirSync(file());
        fs.writeFileSync(file(), 'x');
        writeLastCheck(dir, { at: 9, outcome: 'current', reason: null });
        expect(readLastCheck(dir).kind).toBe('read');
    });

    it('PLUGINS-17: a write the disk refuses says so and does not throw', () => {
        fs.writeFileSync(path.join(dir, 'blocker'), 'a file where the folder should be');
        expect(
            writeLastCheck(path.join(dir, 'blocker'), { at: 1, outcome: 'old', reason: null }),
        ).toBe('unwritable');
    });
});
