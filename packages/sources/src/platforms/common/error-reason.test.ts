import { describe, expect, it } from 'vitest';
import { errorReason } from './error-reason.js';

describe('errorReason', () => {
    it('gives the code of an error that has one, never its message', () => {
        const error = Object.assign(new Error("ENOENT: no such file '/home/user/disc.iso'"), {
            code: 'ENOENT',
        });
        expect(errorReason(error)).toBe('ENOENT');
    });

    it('gives the message of an error with no string code', () => {
        expect(errorReason(new Error('bad header'))).toBe('bad header');
        expect(errorReason(Object.assign(new Error('odd'), { code: 5 }))).toBe('odd');
    });

    it('spells out anything thrown that is not an error', () => {
        expect(errorReason('plain')).toBe('plain');
        expect(errorReason(undefined)).toBe('undefined');
    });
});
