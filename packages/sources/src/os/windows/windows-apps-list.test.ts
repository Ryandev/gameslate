import { describe, expect, it } from 'vitest';
import type { UninstallRecord } from '../os.js';
import {
    APPS_LIST_KEY,
    recordVersionInAppsList,
    regExePath,
    runRegExe,
    type RegResult,
} from './windows-apps-list.js';
import { INNO_APP_ID } from './windows-install.js';

const ENV = { SystemRoot: 'C:\\WINDOWS' };
const REG = 'C:\\WINDOWS\\System32\\reg.exe';
const FOLDER = 'C:\\Users\\Ada\\AppData\\Local\\Programs\\Mabel';
const OURS: UninstallRecord = {
    exe: `${FOLDER}\\unins000.exe`,
    head: Buffer.from(INNO_APP_ID, 'latin1'),
};

/* what reg.exe prints for one value: bytes of the console's code page, read one byte a letter */
const printed = (name: string, data: string) =>
    `\r\n${APPS_LIST_KEY}\r\n    ${name}    REG_SZ    ${data}\r\n\r\n`;

/* a registry of the test's own: the entry's values, or null for no entry; every call is kept */
function registry(values: Record<string, string> | null) {
    const calls: { program: string; args: string[] }[] = [];
    const run = (program: string, args: string[]): Promise<RegResult> => {
        calls.push({ program, args });
        const [verb, , , name = ''] = args;
        const data = values?.[name];
        if (verb === 'add') {
            if (values === null) return Promise.resolve({ code: 1, out: '' });
            values[name] = args[7] ?? '';
            return Promise.resolve({ code: 0, out: '' });
        }
        return Promise.resolve(
            data === undefined ? { code: 1, out: '' } : { code: 0, out: printed(name, data) },
        );
    };
    return { run, calls, values };
}

const record = (
    values: Record<string, string> | null,
    over: { records?: UninstallRecord[]; env?: NodeJS.ProcessEnv; folder?: string } = {},
) => {
    const world = registry(values);
    return recordVersionInAppsList({
        installFolder: over.folder ?? FOLDER,
        version: '2.6.0',
        env: over.env ?? ENV,
        recordsIn: () => over.records ?? [OURS],
        run: world.run,
    }).then(result => ({ result, ...world }));
};

const entryOf = (appPath: string, version = '2.5.0') => ({
    'Inno Setup: App Path': appPath,
    DisplayVersion: version,
});

describe('regExePath (UPDATES-37)', () => {
    it('UPDATES-37: reg.exe is the one in the System32 of SystemRoot; no SystemRoot, or one that is not a full path, gives none', () => {
        expect(regExePath(ENV)).toBe(REG);
        expect(regExePath({ SystemRoot: 'D:\\Win\\' })).toBe('D:\\Win\\System32\\reg.exe');
        for (const SystemRoot of [undefined, '', 'Windows', '.\\Windows', '\\Windows', 'C:Windows'])
            expect(regExePath({ SystemRoot }), String(SystemRoot)).toBeNull();
    });
});

describe('recordVersionInAppsList (UPDATES-37)', () => {
    it('UPDATES-37: the entry of this folder gets the running version, through reg.exe by its full path', async () => {
        const done = await record(entryOf(FOLDER));
        expect(done.result).toBe('written');
        expect(done.values?.DisplayVersion).toBe('2.6.0');
        expect(done.calls.length).toBeGreaterThan(1);
        for (const call of done.calls) expect(call.program).toBe(REG);
        expect(done.calls.at(-1)?.args).toEqual([
            'add',
            APPS_LIST_KEY,
            '/v',
            'DisplayVersion',
            '/t',
            'REG_SZ',
            '/d',
            '2.6.0',
            '/f',
        ]);
    });

    it('UPDATES-37: no usable SystemRoot starts no program and writes nothing', async () => {
        for (const env of [{}, { SystemRoot: 'Windows' }]) {
            const done = await record(entryOf(FOLDER), { env });
            expect(done.result).toBe('unsupported');
            expect(done.calls).toEqual([]);
        }
    });

    it('UPDATES-37: an entry that already says the version is not written again', async () => {
        const done = await record(entryOf(FOLDER, '2.6.0'));
        expect(done.result).toBe('already');
        expect(done.calls.some(call => call.args[0] === 'add')).toBe(false);
    });

    it('UPDATES-37: a folder with no installer record of Mabel (a zip) is left alone, and reg.exe is not asked', async () => {
        const other = { exe: OURS.exe, head: Buffer.from('{SOME-OTHER-APP}', 'latin1') };
        for (const records of [[], [other]]) {
            const done = await record(entryOf(FOLDER), { records });
            expect(done.result).toBe('not-installed');
            expect(done.calls).toEqual([]);
        }
    });

    it('UPDATES-37: an entry with no App Path, or one of another folder, is left alone even where this folder has the record', async () => {
        const none = await record(null);
        expect(none.result).toBe('not-installed');
        for (const other of [`${FOLDER}2`, `${FOLDER}\\app`, 'C:\\Elsewhere\\Mabel']) {
            const done = await record(entryOf(other));
            expect(done.result, other).toBe('not-installed');
            expect(done.calls.some(call => call.args[0] === 'add')).toBe(false);
        }
    });

    it('UPDATES-37: the folder is compared whole, in any letter case, with or without a closing slash', async () => {
        const done = await record(entryOf(`${FOLDER.toUpperCase()}\\`));
        expect(done.result).toBe('written');
    });

    it('UPDATES-37: a player whose Windows name has an accent keeps the number up to date, whatever the code page prints the accent as', async () => {
        const folder = 'C:\\Users\\Zoë\\AppData\\Local\\Programs\\Mabel';
        const ours = { exe: `${folder}\\unins000.exe`, head: OURS.head };
        /* the same folder as reg.exe prints it: UTF-8 bytes, code page 850's byte, or a `?` */
        const asPrinted = [
            Buffer.from(folder, 'utf8').toString('latin1'),
            Buffer.from(folder, 'latin1').toString('latin1'),
            folder.replace('ë', '?'),
        ];
        for (const appPath of asPrinted) {
            const done = await record(entryOf(appPath), { folder, records: [ours] });
            expect(done.result, appPath).toBe('written');
        }
        /* and another folder is still another folder */
        const elsewhere = Buffer.from('C:\\Users\\Zoë\\Other\\Mabel', 'utf8').toString('latin1');
        const done = await record(entryOf(elsewhere), { folder, records: [ours] });
        expect(done.result).toBe('not-installed');
    });

    it('UPDATES-37: a refused write throws, naming the value', async () => {
        const world = registry(entryOf(FOLDER));
        const run = (program: string, args: string[]) =>
            args[0] === 'add' ? Promise.resolve({ code: 5, out: '' }) : world.run(program, args);
        await expect(
            recordVersionInAppsList({
                installFolder: FOLDER,
                version: '2.6.0',
                env: ENV,
                recordsIn: () => [OURS],
                run,
            }),
        ).rejects.toThrow(/DisplayVersion failed \(exit 5\)/);
    });
});

describe('runRegExe (UPDATES-37)', () => {
    /* a stand-in program: node, which prints bytes, exits with a code, or isn't there */
    const node = (script: string) => runRegExe(process.execPath, ['-e', script]);

    it('UPDATES-37: its output is one character per byte, so a code page’s accent never becomes a replacement character', async () => {
        const done = await node('process.stdout.write(Buffer.from([0x5a, 0x6f, 0xc3, 0xab]))');
        expect(done).toEqual({ code: 0, out: 'Zo\u00c3\u00ab' });
    });

    it('UPDATES-37: its exit code is the program’s, and a program that can’t start is -1', async () => {
        expect((await node('process.exit(5)')).code).toBe(5);
        expect((await runRegExe('/no/such/reg.exe', [])).code).toBe(-1);
    });
});
