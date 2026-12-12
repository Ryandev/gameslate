import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { withoutPath } from './without-path.js';

describe('a file in what drive prints', () => {
    it('is never named by its path: a file error keeps only its code, wrapped or not', () => {
        const file = '/home/user/discs/My Game (USA).cue';
        const read = () => fs.readFileSync(file);
        expect(() => withoutPath('the disc', read)).toThrow(
            /^the disc couldn't be read \(ENOENT\)$/,
        );
        const wrapped = () => {
            try {
                read();
            } catch (e) {
                throw new Error(`couldn't be read: ${e instanceof Error ? e.message : ''}`, {
                    cause: e,
                });
            }
        };
        expect(() => withoutPath('the disc', wrapped)).toThrow(
            /^the disc couldn't be read \(ENOENT\)$/,
        );
        expect(() =>
            withoutPath('the disc', () => {
                throw new Error('a parse fault');
            }),
        ).toThrow('a parse fault');
    });
});
