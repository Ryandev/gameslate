import { describe, expect, it } from 'vitest';
import { filesWith } from './record-files.js';

describe('GAMEDIR-52: the files a record holds for each folder', () => {
    it('GAMEDIR-52: a new answer for one folder gives another folder with no entry none', () => {
        const all = { loc: { '/a': ['a.bin'] } };
        const after = filesWith(all, 'loc', { kept: ['/a', '/b'], dir: '/b', patterns: ['b.bin'] });
        expect(after['loc']).toEqual({ '/a': ['a.bin'], '/b': ['b.bin'] });
        const other = filesWith(all, 'loc', { kept: ['/a', '/b'], dir: '/a', patterns: ['c.bin'] });
        expect(other['loc']).toEqual({ '/a': ['c.bin'] });
        expect(Object.hasOwn(other['loc'] ?? {}, '/b')).toBe(false);
    });
});
