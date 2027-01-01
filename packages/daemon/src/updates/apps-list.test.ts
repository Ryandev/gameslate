import { describe, expect, it } from 'vitest';
import {
    APPS_LIST_KEY,
    APP_PATH_VALUE,
    DISPLAY_VERSION_VALUE,
    recordVersionInAppsList,
    windowsAppsListEntry,
    type AppsListEntry,
    type RunReg,
} from './apps-list.js';

const FOLDER = 'C:\\Users\\Ada\\AppData\\Local\\Programs\\Mabel';

/* an in-memory entry: null for no entry at all */
function entryOf(values: Record<string, string> | null) {
    const writes: string[][] = [];
    const entry: AppsListEntry = {
        read: name => Promise.resolve(values?.[name] ?? null),
        write: (name, data) => {
            writes.push([name, data]);
            return Promise.resolve();
        },
    };
    return { entry, writes };
}

const record = (values: Record<string, string> | null, version = '2.6.0') => {
    const world = entryOf(values);
    return recordVersionInAppsList({
        entry: world.entry,
        installFolder: FOLDER,
        version,
    }).then(result => ({ result, ...world }));
};

describe('recordVersionInAppsList (UPDATES-37)', () => {
    it('UPDATES-37: the entry of this folder gets the running version', async () => {
        const done = await record({
            [APP_PATH_VALUE]: FOLDER,
            [DISPLAY_VERSION_VALUE]: '2.5.0',
        });
        expect(done.result).toBe('written');
        expect(done.writes).toEqual([[DISPLAY_VERSION_VALUE, '2.6.0']]);
    });

    it('UPDATES-37: the folder is compared whole, in any letter case, with or without a closing slash', async () => {
        const done = await record({
            [APP_PATH_VALUE]: `${FOLDER.toUpperCase()}\\`,
            [DISPLAY_VERSION_VALUE]: '2.5.0',
        });
        expect(done.result).toBe('written');
    });

    it('UPDATES-37: an entry that already says the version is not written again', async () => {
        const done = await record({ [APP_PATH_VALUE]: FOLDER, [DISPLAY_VERSION_VALUE]: '2.6.0' });
        expect(done.result).toBe('already');
        expect(done.writes).toEqual([]);
    });

    it('UPDATES-37: no entry (a zip), or the entry of another folder, is left alone', async () => {
        const none = await record(null);
        expect(none.result).toBe('not-installed');
        expect(none.writes).toEqual([]);
        for (const other of [`${FOLDER}2`, `${FOLDER}\\app`, 'C:\\Elsewhere\\Mabel']) {
            const done = await record({
                [APP_PATH_VALUE]: other,
                [DISPLAY_VERSION_VALUE]: '2.5.0',
            });
            expect(done.result).toBe('not-installed');
            expect(done.writes).toEqual([]);
        }
    });
});

describe('windowsAppsListEntry (UPDATES-37)', () => {
    it('UPDATES-37: reads a value out of reg.exe query, and null when reg.exe finds no key or value', async () => {
        const calls: string[][] = [];
        const run: RunReg = args => {
            calls.push(args);
            return Promise.resolve(
                args[3] === DISPLAY_VERSION_VALUE
                    ? {
                          code: 0,
                          out: `\r\n${APPS_LIST_KEY}\r\n    DisplayVersion    REG_SZ    2.5.0\r\n\r\n`,
                      }
                    : { code: 1, out: '' },
            );
        };
        const entry = windowsAppsListEntry(run);
        expect(await entry.read(DISPLAY_VERSION_VALUE)).toBe('2.5.0');
        expect(await entry.read(APP_PATH_VALUE)).toBeNull();
        expect(calls[0]).toEqual(['query', APPS_LIST_KEY, '/v', DISPLAY_VERSION_VALUE]);
    });

    it('UPDATES-37: writes a string value with reg.exe add, and a refused write throws', async () => {
        const calls: string[][] = [];
        const ok = windowsAppsListEntry(args => {
            calls.push(args);
            return Promise.resolve({ code: 0, out: '' });
        });
        await ok.write(DISPLAY_VERSION_VALUE, '2.6.0');
        expect(calls).toEqual([
            [
                'add',
                APPS_LIST_KEY,
                '/v',
                DISPLAY_VERSION_VALUE,
                '/t',
                'REG_SZ',
                '/d',
                '2.6.0',
                '/f',
            ],
        ]);
        const refused = windowsAppsListEntry(() => Promise.resolve({ code: 1, out: '' }));
        await expect(refused.write(DISPLAY_VERSION_VALUE, '2.6.0')).rejects.toThrow(/failed/);
    });
});
