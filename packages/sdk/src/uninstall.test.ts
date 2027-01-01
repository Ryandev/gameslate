import { describe, expect, it } from 'vitest';
import {
    UninstallBodySchema,
    UninstallPostResponseSchema,
    UninstallResponseSchema,
} from './uninstall-schema.js';

describe('SETTINGS-588: the page reads the PC’s uninstall answers leniently', () => {
    const view = {
        here: true,
        install: { kind: 'installer', folder: '~\\Mabel' },
        dataFolders: ['~\\.config'],
        movedFolders: [],
        certificates: false,
        started: false,
    };

    it('ignores a key it does not know, in the answer and in what the install says', () => {
        const newer = {
            ...view,
            install: { ...view.install, signed: true },
            diskUsed: 12,
        };
        expect(UninstallResponseSchema.parse(newer)).toMatchObject({ here: true, started: false });
        expect(UninstallResponseSchema.parse({ here: false, why: 'newer' })).toEqual({
            here: false,
        });
        expect(UninstallPostResponseSchema.parse({ kind: 'started', pid: 4 })).toEqual({
            kind: 'started',
        });
    });

    it('still refuses an answer it cannot read: a missing key, or an install kind it does not know', () => {
        expect(() => UninstallResponseSchema.parse({ ...view, started: undefined })).toThrow();
        expect(() =>
            UninstallResponseSchema.parse({ ...view, install: { kind: 'store' } }),
        ).toThrow();
    });

    it('keeps what the page sends strict: the PC reads nothing but the one choice', () => {
        expect(UninstallBodySchema.safeParse({ keepData: true }).success).toBe(true);
        expect(UninstallBodySchema.safeParse({ keepData: true, path: 'C:\\' }).success).toBe(false);
    });
});
