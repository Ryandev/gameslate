import { describe, expect, it } from 'vitest';
import { loaded } from '../testing/plugin-control.js';
import { manifestOf } from '../testing/consent.js';
import { readingEntries } from './reading-view.js';

const withBuilds = (builds: { id: string; name: string; version?: string }[]) => ({
    ...loaded(),
    plugins: [{ manifest: manifestOf({ id: 'demo', builds }), dir: '/nowhere' }],
});
const record = (buildId: string) => ({
    gameId: 'g',
    program: 'soh.exe',
    pid: 7,
    buildId,
    how: "program's memory" as const,
    since: 0,
});

describe('readingEntries: the build named', () => {
    it('SETTINGS-664: by its version when the plugin gives one, by its name when it gives none', () => {
        const l = withBuilds([
            { id: 'a', name: 'soh.exe', version: '9.3.3' },
            { id: 'b', name: 'soh.elf' },
        ]);
        const said = (id: string) =>
            readingEntries({ records: [record(id)], activeGame: 'g' }, l)[0]?.build;
        expect(said('a')).toBe('9.3.3');
        expect(said('b')).toBe('soh.elf');
    });
});
