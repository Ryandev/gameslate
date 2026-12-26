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
        'D:\\Steam',
        'D:\\Tools',
    ],
    links: { [`${HOME}\\Games\\hidden`]: `${HOME}\\AppData\\Local\\Temp` },
});
const env = { GAMESLATE_APP_DIR: 'C:\\Program Files\\GameSlate' };
const ctx: PathContext = {
    pc: gameFolderRoots(HOME, () => {}, windowsHost(env, disk)),
    ownNode: OWN_NODE,
};
const problem = (file: string, pid = 4242) => programPathProblem(pid, file, ctx);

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

    it('WINGAME-04: GameSlate’s own Node is refused by identity even outside its own folders', () => {
        const elsewhere = { ...ctx, ownNode: 'd:\\tools\\node.exe' };
        expect(programPathProblem(1, 'D:\\TOOLS\\Node.exe', elsewhere)).toBe(
            "GameSlate's own program",
        );
        expect(programPathProblem(1, 'D:\\Tools\\other.exe', elsewhere)).toBeNull();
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
    ])('WINGAME-04: %s is not refused', (_name, file) => {
        expect(problem(file)).toBeNull();
    });

    it.each([
        ['Windows’ own folder', 'C:\\Windows\\System32\\soh.exe', /Windows/],
        ['AppData whole', `${HOME}\\AppData\\Local\\Temp\\soh.exe`, /AppData/],
        ['a junction that leads into AppData', `${HOME}\\Games\\hidden\\soh.exe`, /AppData/],
        ['Steam’s own logins', 'C:\\Program Files (x86)\\Steam\\config\\soh.exe', /logins/],
        [
            'GameSlate’s own folders',
            'C:\\Program Files\\GameSlate\\app\\node\\soh.exe',
            /GameSlate/,
        ],
        ['a Steam folder anywhere, which holds logins', 'D:\\Steam\\soh.exe', /logins/],
        ['a drive root', 'C:\\soh.exe', /holds/],
    ])('WINGAME-04: %s is refused', (_name, file, why) => {
        expect(problem(file)).toMatch(why);
    });

    it('WINGAME-04: GameSlate’s own Node is refused by its real path, whatever it is called', () => {
        expect(problem('C:\\Program Files\\GameSlate\\app\\node\\node.exe')).not.toBeNull();
        expect(problem('C:\\PROGRAM FILES\\GAMESLATE\\app\\node\\NODE.EXE')).not.toBeNull();
    });

    it('WINGAME-04: GameSlate’s own Node is refused by identity even outside its own folders', () => {
        const elsewhere = { ...ctx, ownNode: 'd:\\tools\\node.exe' };
        expect(programPathProblem(1, 'D:\\TOOLS\\Node.exe', elsewhere)).toBe(
            "GameSlate's own program",
        );
        expect(programPathProblem(1, 'D:\\Tools\\other.exe', elsewhere)).toBeNull();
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
    ])('WINGAME-04: %s is refused, with no path in the words', (_name, file) => {
        const why = problem(file);
        expect(why).toMatch(/network share|plain local/);
        expect(why).not.toContain('Games');
    });
});
