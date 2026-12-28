import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gameFolderRoots, subfolderIsGame } from './game-folders.js';
import {
    folderInputs,
    InputLimitError,
    MAX_ANY_SUBFOLDERS,
    MAX_INPUT_FILES,
    readableInputs,
} from './input-folders.js';

/* a disc kept in a folder of its own, as ChimeraOS keeps a Dreamcast .gdi (#135) */
let home = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-any-sub-')));
    vi.stubEnv('HOME', home);
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const touch = (dir: string, ...files: string[]) => {
    for (const f of files) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.writeFileSync(path.join(dir, f), '');
    }
};
const rel = (dir: string, files: string[]) => files.map(f => path.relative(dir, f));

describe('a * folder part (FILES-24)', () => {
    it('FILES-24: reaches each folder one level in whose name FILES-27 takes, and only the files named', () => {
        const dir = path.join(home, 'content');
        touch(
            dir,
            'top.gdi',
            'Sonic Adventure/disc.gdi',
            'Sonic Adventure/track03.bin',
            'Sonic_B/disc.gdi',
            'Sonic_B/notes.txt',
            'Sonic_B/deep/x.gdi',
            '.hidden/disc.gdi',
            'Odd Name/disc.gdi',
        );
        /* a hidden folder is left out; a name with a space is reached (FILES-27) */
        expect(rel(dir, folderInputs(dir, ['*/*.gdi', '*/*.bin']))).toEqual([
            path.join('Odd Name', 'disc.gdi'),
            path.join('Sonic Adventure', 'disc.gdi'),
            path.join('Sonic Adventure', 'track03.bin'),
            path.join('Sonic_B', 'disc.gdi'),
        ]);
    });

    it('FILES-24: takes no file at the top, and a named folder is listed once beside it', () => {
        const dir = path.join(home, 'content');
        touch(dir, 'top.gdi', 'mods/a.o2r', 'g1/a.o2r');
        expect(rel(dir, folderInputs(dir, ['*/*.o2r', 'mods/*.o2r']))).toEqual([
            path.join('g1', 'a.o2r'),
            path.join('mods', 'a.o2r'),
        ]);
    });
});

describe('a * folder part over a folder that is not there (FIRSTRUN-30)', () => {
    it('FIRSTRUN-30: holds no subfolders when missing or no folder, and still reports any other error', () => {
        const missing = path.join(home, 'nowhere');
        expect(folderInputs(missing, ['*/*.gdi'])).toEqual([]);
        touch(home, 'afile');
        expect(folderInputs(path.join(home, 'afile'), ['*/*.gdi'])).toEqual([]);
        const dir = path.join(home, 'content');
        touch(dir, 'g/disc.gdi');
        const real = fs.readdirSync;
        const denied = vi.spyOn(fs, 'readdirSync').mockImplementation((...args) => {
            if (String(args[0]) === dir)
                throw Object.assign(new Error('denied'), { code: 'EACCES' });
            return Reflect.apply(real, fs, args);
        });
        try {
            expect(() => folderInputs(dir, ['*/*.gdi'])).toThrow(/EACCES/);
        } finally {
            denied.mockRestore();
        }
    });
});

describe('a disc folder named for its release (FILES-27, FILES-28)', () => {
    it('FILES-27: "Sonic Adventure (USA)/disc.gdi" and its tracks are handed over', () => {
        const dir = path.join(home, 'content');
        touch(
            dir,
            'Sonic Adventure (USA)/disc.gdi',
            'Sonic Adventure (USA)/track01.bin',
            'Sonic Adventure (USA)/track02.raw',
            "Director's Cut [Rev A], 1 & 2! +/disc.gdi",
            'Pokémon Ünï/disc.gdi',
        );
        expect(rel(dir, folderInputs(dir, ['*/*.gdi', '*/*.bin']))).toEqual([
            "Director's Cut [Rev A], 1 & 2! +/disc.gdi",
            'Pokémon Ünï/disc.gdi',
            'Sonic Adventure (USA)/disc.gdi',
            'Sonic Adventure (USA)/track01.bin',
        ]);
    });

    it('FILES-27: hidden, system-looking and odd-named folders are still left out', () => {
        const dir = path.join(home, 'content');
        const bad = [
            '.hidden',
            '-dash',
            'with\nnewline',
            'bidi‮evil',
            'zero​width',
            'tab\tname',
            'nul',
            'NUL.x',
            'trailing.',
            'trailing ',
            'tilde~1',
            'long'.padEnd(129, 'x'),
        ];
        touch(dir, 'ok (1)/disc.gdi');
        for (const name of bad) touch(dir, `${name}/disc.gdi`);
        expect(rel(dir, folderInputs(dir, ['*/*.gdi']))).toEqual([path.join('ok (1)', 'disc.gdi')]);
    });

    it('FILES-28: a link named like a disc is not followed, nor a name that tries to leave', () => {
        const dir = path.join(home, 'content');
        const elsewhere = path.join(home, 'elsewhere');
        touch(dir, 'Real Disc (USA)/disc.gdi');
        touch(elsewhere, 'disc.gdi');
        fs.symlinkSync(elsewhere, path.join(dir, 'Linked Disc (USA)'));
        /* a file named like a folder is no folder; a name with ".." inside it stays one name */
        fs.writeFileSync(path.join(dir, 'File (USA)'), '');
        touch(dir, 'a..b (USA)/disc.gdi');
        const files = folderInputs(dir, ['*/*.gdi']);
        expect(rel(dir, files)).toEqual([
            path.join('Real Disc (USA)', 'disc.gdi'),
            path.join('a..b (USA)', 'disc.gdi'),
        ]);
        for (const f of files) expect(path.relative(dir, f).startsWith('..')).toBe(false);
    });

    it('FILES-28: the folder limit counts folders with spaces too', () => {
        const dir = path.join(home, 'content');
        for (let i = 0; i <= MAX_ANY_SUBFOLDERS; i++)
            fs.mkdirSync(path.join(dir, `Game ${i} (USA)`), { recursive: true });
        expect(() => folderInputs(dir, ['*/*.gdi'])).toThrow(InputLimitError);
    });

    it('FILES-28: the folder rule still leaves one out', () => {
        const dir = path.join(home, 'content');
        touch(dir, 'Game A (USA)/disc.gdi', 'Game B (USA)/disc.gdi');
        const keep = (d: string) => path.basename(d) !== 'Game B (USA)';
        expect(rel(dir, folderInputs(dir, ['*/*.gdi'], keep))).toEqual([
            path.join('Game A (USA)', 'disc.gdi'),
        ]);
    });
});

describe('the folder rule and the limits on a * folder (FILES-25)', () => {
    it('FILES-25: a link to a folder is not followed', () => {
        const dir = path.join(home, 'content');
        const elsewhere = path.join(home, 'elsewhere');
        touch(dir, 'g1/disc.gdi');
        touch(elsewhere, 'disc.gdi');
        fs.symlinkSync(elsewhere, path.join(dir, 'linked'));
        expect(rel(dir, folderInputs(dir, ['*/*.gdi']))).toEqual([path.join('g1', 'disc.gdi')]);
    });

    it('FILES-25: a folder the folder rule refuses is left out, not a reason to refuse the rest', () => {
        const dir = path.join(home, 'content');
        touch(dir, 'g1/disc.gdi', 'g2/disc.gdi');
        const keep = (d: string) => path.basename(d) !== 'g2';
        expect(rel(dir, folderInputs(dir, ['*/*.gdi'], keep))).toEqual([
            path.join('g1', 'disc.gdi'),
        ]);
    });

    it('FILES-25: the file-count limit counts every folder together', () => {
        const dir = path.join(home, 'content');
        fs.mkdirSync(dir);
        for (let i = 0; i < MAX_INPUT_FILES + 1; i++) {
            const sub = path.join(dir, `g${i % 8}`);
            fs.mkdirSync(sub, { recursive: true });
            fs.writeFileSync(path.join(sub, `t${i}.bin`), '');
        }
        expect(() => folderInputs(dir, ['*/*.bin'])).toThrow(InputLimitError);
    });

    it('FILES-25: more folders than MAX_ANY_SUBFOLDERS is a limit', () => {
        const dir = path.join(home, 'content');
        for (let i = 0; i <= MAX_ANY_SUBFOLDERS; i++)
            fs.mkdirSync(path.join(dir, `g${i}`), { recursive: true });
        expect(() => folderInputs(dir, ['*/*.gdi'])).toThrow(InputLimitError);
        fs.rmdirSync(path.join(dir, 'g0'));
        expect(folderInputs(dir, ['*/*.gdi'])).toEqual([]);
    });

    it('FILES-25: a named folder that is a link gets only the patterns naming it, not */ ones', () => {
        const dir = path.join(home, 'content');
        const other = path.join(home, 'other');
        touch(dir, 'g1/disc.gdi');
        touch(other, 'a.o2r', 'secret.txt');
        fs.symlinkSync(other, path.join(dir, 'mods'), 'junction');
        expect(rel(dir, folderInputs(dir, ['mods/*.o2r', '*/*']))).toEqual([
            path.join('g1', 'disc.gdi'),
            path.join('mods', 'a.o2r'),
        ]);
    });

    it('FILES-25: a folder swapped for a link since it was listed is not the folder that was', () => {
        const dir = path.join(home, 'Games', 'content');
        const other = path.join(home, 'Games', 'other');
        touch(dir, 'g1/disc.gdi');
        touch(other, 'disc.gdi');
        const pc = gameFolderRoots(home, () => {});
        expect(subfolderIsGame(path.join(dir, 'g1'), pc)).toBe(true);
        fs.rmSync(path.join(dir, 'g1'), { recursive: true });
        fs.symlinkSync(other, path.join(dir, 'g1'), 'junction');
        expect(subfolderIsGame(path.join(dir, 'g1'), pc)).toBe(false);
    });

    it('FILES-25: a * folder is checked at the real path it was judged at', () => {
        const dir = path.join(home, 'Games', 'content');
        touch(dir, 'g1/disc.gdi');
        const pc = gameFolderRoots(home, () => {});
        const g1 = path.join(fs.realpathSync(dir), 'g1');
        /* the folder leads elsewhere once the folder rule has judged it */
        let judged = false;
        const host = Object.create(pc.host, {
            realFolder: {
                value: (d: string) => {
                    const real = pc.host.realFolder(d);
                    if (d !== g1) return real;
                    const then = judged ? path.join(home, '.ssh') : real;
                    judged = true;
                    return then;
                },
            },
        });
        const read = readableInputs(
            '~/Games/content',
            { label: 'Disc', folders: ['~/Games/content'], files: ['*/*.gdi'] },
            { ...pc, host },
        );
        if (typeof read === 'string') throw new Error(read);
        expect(read.checkedDirs[g1]).toBe(g1);
    });

    it('FILES-25: a build is offered the folder name in each file, and each folder as checked', () => {
        const dir = path.join(home, '.local/share/chimera/content/dreamcast');
        touch(dir, 'Sonic_Adventure/disc.gdi', 'Sonic_Adventure/track03.bin');
        const location = {
            label: 'Disc',
            folders: ['~/.local/share/chimera/content/dreamcast'],
            files: ['*/*.gdi', '*/*.bin'],
        };
        const read = readableInputs(
            '~/.local/share/chimera/content/dreamcast',
            location,
            gameFolderRoots(home, () => {}),
        );
        if (typeof read === 'string') throw new Error(read);
        expect(rel(read.dir, read.inputs)).toEqual([
            path.join('Sonic_Adventure', 'disc.gdi'),
            path.join('Sonic_Adventure', 'track03.bin'),
        ]);
        expect(Object.keys(read.checkedDirs)).toContain(path.join(read.dir, 'Sonic_Adventure'));
    });
});
