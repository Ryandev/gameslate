import { describe, expect, it } from 'vitest';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { windowsHost } from '../game-folders/windows-rule.js';
import { fakeDisk } from '../testing/fake-windows-disk.js';
import { listedCandidates, programPathProblem, type PathContext } from './windows-program-gate.js';
import type { WindowsProgram } from './windows-programs.js';

const HOME = 'C:\\Users\\Bob';
const OWN_NODE = 'c:\\program files\\gameslate\\app\\node\\node.exe';
const disk = fakeDisk({
    folders: [
        `${HOME}\\Games\\SoH`,
        `${HOME}\\Downloads\\soh-zip`,
        `${HOME}\\Desktop`,
        `${HOME}\\Documents`,
        `${HOME}\\AppData\\Local\\Temp`,
        `${HOME}\\AppData\\Roaming\\Microsoft\\Credentials`,
        'C:\\Windows\\System32',
        'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Doom',
        'C:\\Program Files (x86)\\Steam\\config',
        'C:\\Program Files\\GameSlate\\app\\node',
        'D:\\Card\\games',
        'D:\\Steam\\bin',
        'D:\\Steam\\steamapps\\workshop\\x',
        'D:\\Steam\\steamapps\\common\\Doom',
        `${HOME}\\Downloads\\GameSlate`,
        'C:\\Games\\GameSlate',
        'C:\\Locked',
        'D:\\Tools',
    ],
    links: {
        [`${HOME}\\Games\\hidden`]: `${HOME}\\AppData\\Local\\Temp`,
        [`${HOME}\\Games\\SoH\\linked.exe`]: '\\\\pc\\share\\evil.exe',
        [`${HOME}\\Games\\SoH\\intoappdata.exe`]: `${HOME}\\AppData\\Local\\Temp\\evil.exe`,
        [`${HOME}\\Games\\SoH\\fine.exe`]: 'D:\\Card\\games\\real.exe',
    },
    denied: ['C:\\Locked'],
});
const env = { GAMESLATE_APP_DIR: 'C:\\Program Files\\GameSlate' };
const ctx: PathContext = {
    pc: gameFolderRoots(HOME, () => {}, windowsHost(env, disk)),
    ownNode: OWN_NODE,
};
const verdictOf = (file: string, pid = 4242, c: PathContext = ctx) =>
    programPathProblem(pid, file, c);
const problem = (file: string, pid = 4242, c: PathContext = ctx): string | null => {
    const v = verdictOf(file, pid, c);
    return 'refused' in v ? v.refused : null;
};

describe('WINGAME-04: a listed program is refused by name, before anything is opened', () => {
    const entries = [{ exeName: 'soh.exe' } as WindowsProgram];
    const proc = (pid: number, exeName: string) => ({ pid, parentPid: 1, exeName });

    it('WINGAME-04: only a listed file name goes on, in any letter case', () => {
        const found = listedCandidates(
            [proc(10, 'SoH.EXE'), proc(11, 'notepad.exe'), proc(12, 'soh.exe.bak')],
            1,
            entries,
        );
        expect(found.map(c => c.process.pid)).toEqual([10]);
    });

    it('WINGAME-04: the daemon’s own pid, a never-readable name and an emulator are left out even when listed', () => {
        const listed = ['soh.exe', 'chrome.exe', 'retroarch.exe'].map(
            exeName => ({ exeName }) as WindowsProgram,
        );
        const found = listedCandidates(
            [
                proc(1, 'soh.exe'),
                proc(2, 'chrome.exe'),
                proc(3, 'retroarch.exe'),
                proc(4, 'soh.exe'),
            ],
            1,
            listed,
        );
        expect(found.map(c => c.process.pid)).toEqual([4]);
    });
});

describe('WINGAME-04: a listed program is refused by path, before its file is opened', () => {
    it.each([
        ["a folder of the home folder's Games", `${HOME}\\Games\\SoH\\soh.exe`],
        [
            'the unzipped Downloads folder (nothing is handed to a plugin)',
            `${HOME}\\Downloads\\soh-zip\\soh.exe`,
        ],
        ['the Desktop', `${HOME}\\Desktop\\soh.exe`],
        ['Documents', `${HOME}\\Documents\\soh.exe`],
        [
            'a Steam library game',
            'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Doom\\soh.exe',
        ],
        ['another drive', 'D:\\Card\\games\\soh.exe'],
        ['a drive root (what it holds is not what it is)', 'C:\\soh.exe'],
        ['Steam’s game folder', 'D:\\Steam\\steamapps\\common\\Doom\\soh.exe'],
    ])('WINGAME-04: %s is not refused', (_name, file) => {
        expect(problem(file)).toBeNull();
    });

    it.each([
        ['Windows’ own folder', 'C:\\Windows\\System32\\soh.exe', /Windows/],
        ['AppData whole', `${HOME}\\AppData\\Local\\Temp\\soh.exe`, /AppData/],
        ['a junction that leads into AppData', `${HOME}\\Games\\hidden\\soh.exe`, /AppData/],
        ['Steam’s own logins', 'C:\\Program Files (x86)\\Steam\\config\\soh.exe', /logins/],
        ['Steam’s client folder', 'D:\\Steam\\bin\\soh.exe', /Steam/],
        ['Steam’s workshop', 'D:\\Steam\\steamapps\\workshop\\x\\soh.exe', /Steam/],
        [
            'the folder where Steam keeps its games, not a game’s',
            'D:\\Steam\\steamapps\\common\\soh.exe',
            /Steam/,
        ],
        [
            'GameSlate’s own folders',
            'C:\\Program Files\\GameSlate\\app\\node\\soh.exe',
            /GameSlate/,
        ],
        ['a Steam folder anywhere', 'D:\\Steam\\soh.exe', /Steam/],
    ])('WINGAME-04: %s is refused', (_name, file, why) => {
        expect(problem(file)).toMatch(why);
    });

    it('WINGAME-04: GameSlate’s own Node is refused by its real path, whatever it is called', () => {
        expect(problem('C:\\Program Files\\GameSlate\\app\\node\\node.exe')).not.toBeNull();
        expect(problem('C:\\PROGRAM FILES\\GAMESLATE\\app\\node\\NODE.EXE')).not.toBeNull();
    });

    it('WINGAME-04: GameSlate’s own Node is refused by identity even outside its own folders', () => {
        const elsewhere = { ...ctx, ownNode: 'd:\\tools\\node.exe' };
        expect(problem('D:\\TOOLS\\Node.exe', 1, elsewhere)).toBe("GameSlate's own program");
        expect(problem('D:\\Tools\\other.exe', 1, elsewhere)).toBeNull();
    });

    it('WINGAME-04: the daemon’s own pid is refused', () => {
        expect(problem(`${HOME}\\Games\\SoH\\soh.exe`, process.pid)).toBe(
            "GameSlate's own program",
        );
    });

    it.each([
        ['a network share', '\\\\pc\\share\\soh.exe'],
        ['a relative path', 'soh.exe'],
        ['a device path', '\\\\?\\C:\\Games\\soh.exe'],
        ['a file link that leads to a share', `${HOME}\\Games\\SoH\\linked.exe`],
    ])('WINGAME-04: %s is refused, with no path in the words', (_name, file) => {
        const why = problem(file);
        expect(why).toMatch(/network share|plain local/);
        expect(why).not.toContain('Games');
    });

    it('WINGAME-04: a file link that leads into AppData is refused, and one that leads to a game folder is judged there', () => {
        expect(problem(`${HOME}\\Games\\SoH\\intoappdata.exe`)).toMatch(/AppData/);
        expect(verdictOf(`${HOME}\\Games\\SoH\\fine.exe`)).toEqual({
            real: 'D:\\Card\\games\\real.exe',
        });
    });

    it('WINGAME-04: a folder that can’t be read is not called a network share, and keeps its cause', () => {
        const v = verdictOf('C:\\Locked\\soh.exe');
        expect(v).toMatchObject({ refused: "its folder can't be read" });
        expect('cause' in v && v.cause instanceof Error).toBe(true);
    });

    it('WINGAME-04: a folder that holds GameSlate’s own is no reason to refuse a program beside it', () => {
        const apps = {
            ...ctx,
            pc: gameFolderRoots(
                HOME,
                () => {},
                windowsHost({ GAMESLATE_APP_DIR: `${HOME}\\Downloads\\GameSlate` }, disk),
            ),
        };
        expect(problem(`${HOME}\\Downloads\\soh.exe`, 4242, apps)).toBeNull();
        expect(problem(`${HOME}\\Downloads\\GameSlate\\soh.exe`, 4242, apps)).toMatch(/GameSlate/);
        const games = {
            ...ctx,
            pc: gameFolderRoots(
                HOME,
                () => {},
                windowsHost({ GAMESLATE_APP_DIR: 'C:\\Games\\GameSlate' }, disk),
            ),
        };
        expect(problem('C:\\Games\\soh.exe', 4242, games)).toBeNull();
        expect(problem('C:\\Games\\GameSlate\\soh.exe', 4242, games)).toMatch(/GameSlate/);
    });
});
