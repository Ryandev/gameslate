import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { posixHost } from './folder-host.js';
import {
    gameFolderRoots,
    hostFolders,
    judgeInputFolder,
    shown,
    type PcGameFolders,
} from './game-folders.js';
import {
    windowsHost,
    windowsNamedProblem,
    windowsRealFolder,
    windowsRuleForm,
    windowsShown,
    type WindowsFs,
} from './windows-folders.js';

const win = path.win32;
const HOME = 'C:\\Users\\Bob';

/* A made-up Windows disk: folders and files as Windows spells them, links and junctions (by
 * where they lead), short names, and folders that can't be opened. Names match in any case, as
 * NTFS does; resolving gives each part's own spelling and long name, as Windows' final path. */
function fakeDisk(opts: {
    folders: string[];
    files?: string[];
    links?: Record<string, string>;
    shortNames?: Record<string, string>;
    denied?: string[];
}): WindowsFs {
    const ancestors = (p: string): string[] =>
        win.dirname(p) === p ? [] : [win.dirname(p), ...ancestors(win.dirname(p))];
    const folders = [...opts.folders, ...opts.folders.flatMap(ancestors)];
    const all = [...folders, ...(opts.files ?? []), ...Object.keys(opts.links ?? {})];
    const key = (p: string) => win.normalize(p).toLowerCase();
    const exact = new Map(all.map(p => [key(p), win.normalize(p)]));
    const links = new Map(Object.entries(opts.links ?? {}).map(([k, v]) => [key(k), v]));
    const shorts = new Map(Object.entries(opts.shortNames ?? {}).map(([k, v]) => [key(k), v]));
    const denied = new Set((opts.denied ?? []).map(key));
    const fail = (code: string) => Object.assign(new Error(code), { code });
    const realpath = (p: string, depth = 0): string => {
        if (depth > 70) throw fail('ELOOP');
        const [drive, ...parts] = win
            .normalize(p)
            .split('\\')
            .filter(s => s !== '');
        let cur = `${(drive ?? '').toUpperCase()}\\`;
        for (const part of parts) {
            let next = win.join(cur, part);
            next = shorts.get(key(next)) ?? next;
            if (denied.has(key(next))) throw fail('EPERM');
            const target = links.get(key(next));
            if (target !== undefined) {
                cur = realpath(win.resolve(cur, target), depth + 1);
                continue;
            }
            const found = exact.get(key(next));
            if (found === undefined) throw fail('ENOENT');
            cur = found;
        }
        return cur;
    };
    return {
        realpath: p => realpath(p),
        isFolder: p => folders.some(f => key(f) === key(p)),
        linkTarget: p => links.get(key(p)) ?? null,
        exists: p => exact.has(key(p)) || links.has(key(p)),
    };
}

const DISK = {
    folders: [
        HOME,
        `${HOME}\\Games`,
        `${HOME}\\Games\\PSX`,
        `${HOME}\\.ssh`,
        `${HOME}\\AppData\\Roaming\\Microsoft\\Credentials`,
        `${HOME}\\AppData\\Local\\Google\\Chrome\\User Data`,
        'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Doom',
        'C:\\Program Files (x86)\\Steam\\config',
        'D:\\Card\\psx',
    ],
    files: [`${HOME}\\Games\\note.txt`, `${HOME}\\.ssh\\id_ed25519`],
};

const pcOn = (disk: WindowsFs, env: Record<string, string> = {}): PcGameFolders =>
    gameFolderRoots(HOME, () => {}, windowsHost(env, disk));

describe('windowsRuleForm', () => {
    it('WINDOWS-01, WINDOWS-02: a drive path either slash, any case, is the rule form', () => {
        expect(windowsRuleForm('C:\\Users\\Bob\\Games')).toBe('/c:/users/bob/games');
        expect(windowsRuleForm('c:/USERS/bob/games/')).toBe('/c:/users/bob/games');
        expect(windowsRuleForm('C:\\')).toBe('/c:');
        expect(() => windowsRuleForm('\\\\server\\share')).toThrow(/not a Windows drive path/);
    });

    it('WINDOWS-02: folds as NTFS compares, never changing a name’s length', () => {
        /* the long s is an S to NTFS; ß has no one-letter upper case and stays */
        expect(windowsRuleForm('C:\\.ſsh')).toBe('/c:/.ssh');
        expect(windowsRuleForm('C:\\Straße')).toBe('/c:/straße');
        expect(windowsRuleForm('C:\\İx').length).toBe('/c:/İx'.length);
    });
});

describe('windowsRealFolder', () => {
    it('WINDOWS-03: follows a junction and a short name to the long name, in its own case', () => {
        const disk = fakeDisk({
            ...DISK,
            links: { [`${HOME}\\Games\\keys`]: `${HOME}\\.ssh` },
            shortNames: { 'C:\\PROGRA~2': 'C:\\Program Files (x86)' },
        });
        expect(windowsRealFolder(`${HOME}\\games\\KEYS`, disk)).toBe(`${HOME}\\.ssh`);
        expect(windowsRealFolder('C:\\PROGRA~2\\steam\\Config', disk)).toBe(
            'C:\\Program Files (x86)\\Steam\\config',
        );
    });

    it('WINDOWS-03: keeps the parts not made yet as written, `..` as Windows takes it', () => {
        const disk = fakeDisk(DISK);
        expect(windowsRealFolder(`${HOME}\\games\\PSX\\later\\x`, disk)).toBe(
            `${HOME}\\Games\\PSX\\later\\x`,
        );
        expect(windowsRealFolder(`${HOME}\\Games\\nope\\..\\..\\.ssh`, disk)).toBe(`${HOME}\\.ssh`);
    });

    it('WINDOWS-03: follows a link to a folder that is missing to where it would lead', () => {
        const disk = fakeDisk({
            ...DISK,
            links: { [`${HOME}\\Games\\later`]: `${HOME}\\.ssh\\x` },
        });
        expect(windowsRealFolder(`${HOME}\\Games\\later\\y`, disk)).toBe(`${HOME}\\.ssh\\x\\y`);
    });

    it("WINDOWS-03: a file in the way, or a folder that can't be opened, can't be read", () => {
        const disk = fakeDisk({ ...DISK, denied: [`${HOME}\\Games\\PSX`] });
        expect(() => windowsRealFolder(`${HOME}\\Games\\note.txt\\x`, disk)).toThrow(/ENOTDIR/);
        expect(() => windowsRealFolder(`${HOME}\\Games\\PSX\\x`, disk)).toThrow(/EPERM/);
    });

    it('WINDOWS-04: refuses shares, device and long-path forms, drive-relative paths, streams and devices', () => {
        const disk = fakeDisk(DISK);
        for (const [folder, why] of [
            ['\\\\nas\\games', 'on a network share'],
            ['//nas/games', 'on a network share'],
            ['\\\\?\\C:\\Users\\Bob\\Games', 'on a network share'],
            ['\\\\.\\C:\\Users', 'on a network share'],
            ['C:Games', 'not a plain folder path'],
            ['Games\\PSX', 'not a plain folder path'],
            [`${HOME}\\Games\\note.txt:hidden`, 'not a plain folder path'],
            [`${HOME}\\Games\\NUL`, 'not a plain folder path'],
            [`${HOME}\\Games\\com1.txt`, 'not a plain folder path'],
        ] as const)
            expect(() => windowsRealFolder(folder, disk), folder).toThrow(why);
        /* a junction to a share, or a mapped drive Windows resolves to one */
        const toShare = fakeDisk(DISK);
        const real = toShare.realpath.bind(toShare);
        toShare.realpath = p =>
            p.toLowerCase().includes('\\games\\nas') ? '\\\\nas\\games' : real(p);
        expect(() => windowsRealFolder(`${HOME}\\Games\\nas`, toShare)).toThrow(
            'on a network share',
        );
        expect(windowsRealFolder(`${HOME}\\Games\\Console`, disk)).toBe(`${HOME}\\Games\\Console`);
    });
});

describe('windowsNamedProblem', () => {
    it('WINDOWS-06: Steam config and userdata in any folder named Steam, and the folder holding them; its games stay', () => {
        expect(windowsNamedProblem('/d:/apps/steam/userdata/1')).toMatch(/^that's Steam's/);
        expect(windowsNamedProblem('/d:/apps/steam/config')).toMatch(/^that's Steam's/);
        expect(windowsNamedProblem('/d:/apps/steam')).toMatch(/^it holds Steam's/);
        expect(windowsNamedProblem('/c:/program files (x86)/steam/steamapps/common/doom')).toBe(
            null,
        );
    });

    it("WINDOWS-07: a drive's root, its recycle bin and System Volume Information", () => {
        expect(windowsNamedProblem('/d:')).toMatch(/^it holds Windows' own files/);
        expect(windowsNamedProblem('/d:/$recycle.bin/s-1-5')).toMatch(/^that's Windows' own/);
        expect(windowsNamedProblem('/e:/system volume information')).toMatch(/^that's Windows'/);
    });

    it("WINDOWS-05: any account's AppData and .ssh under Users", () => {
        expect(windowsNamedProblem('/c:/users/alice/appdata/local')).toMatch(/AppData/);
        expect(windowsNamedProblem('/c:/users/alice/.ssh')).toMatch(/SSH keys/);
        expect(windowsNamedProblem('/c:/users/alice/games')).toBe(null);
    });
});

/* The verdict on a manifest folder (`~/…`) on the made-up disk. */
const judged = (folder: string, disk: WindowsFs, env: Record<string, string> = {}) =>
    judgeInputFolder(folder, [], pcOn(disk, env));

describe('judgeInputFolder on Windows', () => {
    it('WINDOWS-01: the PlayStation plugin’s folders are game folders or not made yet, never refused', () => {
        const disk = fakeDisk(DISK);
        expect(judged('~/Games/PSX', disk)).toEqual({
            verdict: 'game',
            dir: `${HOME}\\Games\\PSX`,
        });
        for (const f of [
            '~/.local/share/chimera/content/ps1',
            '~/Emulation/roms/psx',
            '~/ROMs/psx',
        ])
            expect(judged(f, disk).verdict, f).toBe('game');
    });

    it('WINDOWS-02, WINDOWS-03: a junction to .ssh in any case is refused, saying so', () => {
        const disk = fakeDisk({ ...DISK, links: { [`${HOME}\\games\\Keys`]: `${HOME}\\.SSH` } });
        expect(judged('~/Games/keys', disk)).toEqual({
            verdict: 'forbidden',
            reason: "asks to read ~/Games/keys, a link to ~/.ssh: that's your SSH keys",
        });
    });

    it('WINDOWS-05: AppData, browser profiles and saved logins are refused, closest name first', () => {
        const disk = fakeDisk({
            ...DISK,
            folders: [...DISK.folders, 'E:\\Profile\\Roaming\\Mozilla'],
            links: {
                [`${HOME}\\Games\\chrome`]: `${HOME}\\AppData\\Local\\Google\\Chrome\\User Data`,
                [`${HOME}\\Games\\creds`]: `${HOME}\\AppData\\Roaming\\Microsoft\\Credentials`,
                [`${HOME}\\Games\\data`]: `${HOME}\\AppData`,
                [`${HOME}\\Games\\moved`]: 'E:\\Profile\\Roaming\\Mozilla',
            },
        });
        expect(judged('~/Games/chrome', disk)).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/: that's a web browser's profile$/),
        });
        expect(judged('~/Games/creds', disk).verdict).toBe('forbidden');
        expect(judged('~/Games/creds', disk)).toMatchObject({
            reason: expect.stringMatching(/Windows' saved logins and keys$/),
        });
        expect(judged('~/Games/data', disk)).toMatchObject({
            reason: expect.stringMatching(/: it holds Windows' saved logins and keys$/),
        });
        /* %APPDATA% moved elsewhere: its browsers are refused there too */
        expect(judged('~/Games/moved', disk, { APPDATA: 'E:\\Profile\\Roaming' })).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/a web browser's profile$/),
        });
    });

    it('WINDOWS-05: the home folder itself, and what holds it, are refused', () => {
        const disk = fakeDisk({
            ...DISK,
            links: { [`${HOME}\\Games\\home`]: HOME, [`${HOME}\\Games\\users`]: 'C:\\Users' },
        });
        expect(judged('~/Games/home', disk)).toMatchObject({
            reason: expect.stringMatching(/a link to ~: your whole home folder$/),
        });
        expect(judged('~/Games/users', disk)).toMatchObject({
            reason: expect.stringMatching(/: it holds your home folder$/),
        });
    });

    it("WINDOWS-06: Steam's settings are refused; a game in Steam's own library is a game folder", () => {
        const disk = fakeDisk({
            ...DISK,
            links: { [`${HOME}\\Games\\steamcfg`]: 'C:\\Program Files (x86)\\Steam\\config' },
        });
        const pc = pcOn(disk);
        expect(pc.steamLibraries).toContain('/c:/program files (x86)/steam');
        expect(judged('~/Games/steamcfg', disk)).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/Steam's settings and logins$/),
        });
        const doom = fakeDisk({
            ...DISK,
            links: {
                [`${HOME}\\Games\\doom`]: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Doom',
            },
        });
        expect(judged('~/Games/doom', doom)).toEqual({
            verdict: 'game',
            dir: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Doom',
        });
    });

    it("WINDOWS-07: Windows' own folders and GameSlate's own data are refused", () => {
        const disk = fakeDisk({
            ...DISK,
            folders: [
                ...DISK.folders,
                'C:\\Windows\\System32',
                'C:\\ProgramData\\Microsoft\\Crypto',
            ],
            links: {
                [`${HOME}\\Games\\sys`]: 'C:\\Windows\\System32',
                [`${HOME}\\Games\\pd`]: 'C:\\ProgramData\\Microsoft\\Crypto',
                [`${HOME}\\Games\\own`]: `${HOME}\\.config\\gameslate`,
            },
        });
        for (const f of ['~/Games/sys', '~/Games/pd'])
            expect(judged(f, disk)).toMatchObject({
                verdict: 'forbidden',
                reason: expect.stringMatching(/that's Windows' own files$/),
            });
        expect(judged('~/Games/own', disk)).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/GameSlate's own settings$/),
        });
    });

    it('WINDOWS-04: a game folder leading to a share refuses the plugin, as one that can’t be read', () => {
        const disk = fakeDisk(DISK);
        const real = disk.realpath.bind(disk);
        disk.realpath = p => (p.toLowerCase().endsWith('\\games\\nas') ? '\\\\nas\\psx' : real(p));
        expect(judged('~/Games/nas', disk)).toEqual({
            verdict: 'forbidden',
            reason: "asks to read ~/Games/nas, which can't be read: ~/Games/nas (on a network share)",
        });
    });

    it('WINDOWS-08: a game folder led to another drive is read there; a folder led elsewhere is named by its last part', () => {
        const disk = fakeDisk({ ...DISK, links: { [`${HOME}\\ROMs`]: 'D:\\Card' } });
        expect(judged('~/ROMs/psx', disk)).toEqual({
            verdict: 'game',
            dir: 'D:\\Card\\psx',
        });
        const elsewhere = fakeDisk({ ...DISK, links: { [`${HOME}\\Games\\card`]: 'D:\\Card' } });
        expect(judged('~/Games/card', elsewhere)).toEqual({
            verdict: 'elsewhere',
            reason: expect.stringMatching(
                /^asks to read ~\/Games\/card, a link to …\/Card: not a game folder/,
            ),
        });
    });
});

describe('shown on Windows', () => {
    it('WINDOWS-08: ~/… with forward slashes and the folder’s own case, else the last part', () => {
        expect(shown(`${HOME}\\Games\\PSX`, HOME)).toBe('~/Games/PSX');
        expect(shown('c:\\users\\bob\\Games\\PSX', HOME)).toBe('~/Games/PSX');
        expect(windowsShown(HOME, 'c:/users/bob/')).toBe('~');
        expect(shown('D:\\Card\\psx', HOME)).toBe('…/psx');
        expect(shown('D:\\', HOME)).toBe('D:\\');
    });
});

describe('the manifest as written, on Windows', () => {
    it('WINDOWS-04: a backslash, a stream, a trailing dot or a device name refuses the plugin', () => {
        const disk = fakeDisk(DISK);
        for (const f of [
            '~/Games/a\\..\\.hidden',
            '~/Games/PSX:x',
            '~/Games/PSX.',
            '~/Games/PSX ',
            '~/Games/NUL',
            '~/Games/conin$',
            '~/Games/a*',
            '~/Games/PSX\u0007',
        ])
            expect(judged(f, disk), f).toEqual({
                verdict: 'forbidden',
                reason: `asks to read ${f}: not a plain folder path`,
            });
        expect(judgeInputFolder('~/Games', ['PSX', 'aux'], pcOn(disk)).verdict).toBe('forbidden');
        expect(judged('~/Games/PSX', disk).verdict).toBe('game');
    });

    it("WINDOWS-03, WINDOWS-04: a part that's there but has no drive path can't be judged as not made yet", () => {
        const disk = fakeDisk(DISK);
        const real = disk.realpath.bind(disk);
        /* a volume mounted with no letter: lstat sees it, Windows gives it no drive path */
        disk.realpath = p => {
            if (p.toLowerCase().startsWith(`${HOME}\\games\\vol`.toLowerCase()))
                throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
            return real(p);
        };
        disk.exists = p => p.toLowerCase() === `${HOME}\\games\\vol`.toLowerCase();
        expect(() => windowsRealFolder(`${HOME}\\Games\\vol\\x`, disk)).toThrow(
            'not a plain folder path',
        );
    });
});

describe("Windows' never-readable places", () => {
    it("WINDOWS-07: the player's own files and GameSlate's own folder are refused", () => {
        const disk = fakeDisk({
            ...DISK,
            folders: [...DISK.folders, `${HOME}\\Documents`, 'E:\\GameSlate-2.3.0', 'F:\\OneDrive'],
            links: {
                [`${HOME}\\Games\\docs`]: `${HOME}\\Documents`,
                [`${HOME}\\Games\\app`]: 'E:\\GameSlate-2.3.0',
                [`${HOME}\\Games\\od`]: 'F:\\OneDrive',
            },
        });
        const env = { GAMESLATE_APP_DIR: 'E:\\GameSlate-2.3.0', OneDrive: 'F:\\OneDrive' };
        expect(judged('~/Games/docs', disk, env)).toMatchObject({
            reason: expect.stringMatching(/your own files$/),
        });
        expect(judged('~/Games/app', disk, env)).toMatchObject({
            reason: expect.stringMatching(/GameSlate's own files$/),
        });
        expect(judged('~/Games/od', disk, env)).toMatchObject({
            reason: expect.stringMatching(/your own files$/),
        });
    });

    it('WINDOWS-05: a moved AppData adds places and never takes the default away', () => {
        const never = pcOn(fakeDisk(DISK), {
            APPDATA: 'E:\\Roaming',
            LOCALAPPDATA: 'not a path',
        }).never.map(n => n.folder);
        expect(never).toContain('/c:/users/bob/appdata/roaming/mozilla');
        expect(never).toContain('/e:/roaming/mozilla');
        expect(never.some(n => n.includes('not a path'))).toBe(false);
    });
});

describe('hostFolders', () => {
    it('WINDOWS-01, WINDOWS-10: Windows gets its own rule; Linux keeps the rule as it was', () => {
        expect(hostFolders('win32', {}).ruleForm('C:\\Users\\Bob')).toBe('/c:/users/bob');
        expect(hostFolders('linux', {})).toBe(posixHost);
        expect(posixHost.ruleForm('/home/user/Games')).toBe('/home/user/Games');
        expect(posixHost.namedProblem('/home/user/steam')).toBe(null);
        expect(posixHost.manifestProblem('~/Games/a\\b')).toBe(null);
    });
});
