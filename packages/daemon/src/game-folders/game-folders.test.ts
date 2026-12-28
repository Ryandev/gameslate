import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    gameFolderRoots,
    judgeInputFolder,
    realFolder,
    steamLibraryPaths,
    type PcGameFolders,
} from './game-folders.js';

/* A home folder of its own per test, laid out as a ChimeraOS PC's: Steam, ROMs, keys. */
let home = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-home-')));
    for (const d of ['.ssh', '.local/share/Steam/steamapps/common/Doom', 'ROMs/n64', 'Games'])
        fs.mkdirSync(path.join(home, d), { recursive: true });
    fs.writeFileSync(path.join(home, '.ssh', 'id_ed25519'), 'secret');
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const at = (rel: string) => path.join(home, rel);
const link = (rel: string, target: string) => fs.symlinkSync(target, at(rel));

describe('realFolder', () => {
    it('SETTINGS-42: follows links, then `..` from where the link leads', () => {
        fs.mkdirSync(at('.ssh/inner'));
        link('Games/keys', at('.ssh/inner'));
        expect(realFolder(at('Games/keys'))).toBe(at('.ssh/inner'));
        /* the kernel's `..`: from the link's target, not lexically back to Games */
        /* joined by hand: path.join would drop `keys/..` before the link is followed */
        expect(realFolder(`${at('Games/keys')}/..`)).toBe(at('.ssh'));
        expect(realFolder(`${at('Games/keys')}/../id_ed25519`)).toBe(at('.ssh/id_ed25519'));
    });

    it('SETTINGS-42: resolves a relative link, a chain of links and a folder not made yet', () => {
        link('Games/a', '../ROMs');
        link('Games/b', at('Games/a'));
        expect(realFolder(at('Games/b/n64'))).toBe(at('ROMs/n64'));
        expect(realFolder(at('Games/b/n64/not-yet/x'))).toBe(at('ROMs/n64/not-yet/x'));
    });

    it('SETTINGS-42: follows a link to a folder that is missing to where it would lead', () => {
        link('Games/later', at('.ssh/not-yet'));
        expect(realFolder(at('Games/later'))).toBe(at('.ssh/not-yet'));
    });

    it("throws on a loop of links, or a file in the way, as a path that can't be read", () => {
        link('Games/x', at('Games/y'));
        link('Games/y', at('Games/x'));
        expect(() => realFolder(at('Games/x'))).toThrow(/can't be read: .*more than 40 links/);
        fs.writeFileSync(at('Games/file'), 'x');
        expect(() => realFolder(at('Games/file/inside/deeper'))).toThrow(
            /can't be read: .*ENOTDIR/,
        );
    });
});

describe('steamLibraryPaths', () => {
    it('matches the key in any case', () => {
        expect(steamLibraryPaths('"0" { "Path" "/a" } "1" { "PATH" "/b" }')).toEqual(['/a', '/b']);
    });

    it("reads each library's path from libraryfolders.vdf, escapes undone", () => {
        const vdf = [
            '"libraryfolders"',
            '{',
            '\t"0"',
            '\t{',
            `\t\t"path"\t\t"${home}/.local/share/Steam"`,
            '\t\t"label"\t\t""',
            '\t\t"apps"\t\t{ "2280"\t\t"123" }',
            '\t}',
            '\t"1"',
            '\t{',
            '\t\t"path"\t\t"/run/media/deck/SD \\"card\\""',
            '\t}',
            '}',
        ].join('\n');
        expect(steamLibraryPaths(vdf)).toEqual([
            `${home}/.local/share/Steam`,
            '/run/media/deck/SD "card"',
        ]);
    });
});

/* the roots, with the log lines gathering them wrote */
function rootsOf(h: string = home): { pc: PcGameFolders; lines: string[] } {
    const lines: string[] = [];
    return { pc: gameFolderRoots(h, l => lines.push(l)), lines };
}
const judge = (folder: string, subfolders: string[] = []) =>
    judgeInputFolder(folder, subfolders, rootsOf().pc);
const VDF = '.local/share/Steam/steamapps/libraryfolders.vdf';

describe('gameFolderRoots', () => {
    it("SETTINGS-40: adds the libraries Steam's vdf lists, links resolved", () => {
        const sd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sd-')));
        try {
            fs.writeFileSync(
                at(VDF),
                `"libraryfolders" { "0" { "path" "${home}/.local/share/Steam" } "1" { "path" "${sd}" } }`,
            );
            link('SteamLibrary', sd);
            const { pc, lines } = rootsOf();
            expect(pc.home).toBe(home);
            expect(pc.steamLibraries).toContain(sd);
            expect(pc.steamLibraries).toContain(at('.local/share/Steam'));
            expect(lines).toEqual([]);
            expect(judge('~/SteamLibrary/steamapps/common/Doom')).toEqual({
                verdict: 'game',
                dir: path.join(sd, 'steamapps/common/Doom'),
            });
        } finally {
            fs.rmSync(sd, { recursive: true, force: true });
        }
    });

    it.skipIf(process.getuid?.() === 0)(
        "SETTINGS-43: never reads Steam's config/ copy of the list, a never-readable place",
        () => {
            /* the systemd unit hides config/ (InaccessiblePaths, from neverReadableIn): reading
             * it there gave EACCES and three false "left out" lines on every start */
            fs.writeFileSync(
                at(VDF),
                `"libraryfolders" { "0" { "path" "${home}/.local/share/Steam" } }`,
            );
            const config = at('.local/share/Steam/config');
            fs.mkdirSync(config, { recursive: true });
            fs.writeFileSync(path.join(config, 'libraryfolders.vdf'), '"libraryfolders" {}');
            fs.chmodSync(config, 0o000);
            try {
                const { pc, lines } = rootsOf();
                expect(pc.dropped).toEqual([]);
                expect(lines).toEqual([]);
                expect(pc.steamLibraries).toContain(at('.local/share/Steam'));
            } finally {
                fs.chmodSync(config, 0o700);
            }
        },
    );

    it('SETTINGS-42: drops a game folder that leads to the home folder or a refused one', () => {
        fs.rmdirSync(at('Games'));
        link('Games', home);
        fs.rmSync(at('ROMs'), { recursive: true });
        link('ROMs', at('.ssh'));
        const { pc, lines } = rootsOf();
        expect(pc.folders).not.toContain(home);
        expect(pc.folders).not.toContain(at('.ssh'));
        expect(lines.join('\n')).toMatch(/left out of the game folders: .*your whole home folder/);
        expect(judge('~/Games/Documents')).toEqual({
            verdict: 'forbidden',
            reason: expect.stringMatching(/needs ~: leads where no plugin may read/),
        });
    });

    it('SETTINGS-40: a library is only one Steam lists', () => {
        fs.mkdirSync(at('Other/steamapps/common/Doom'), { recursive: true });
        expect(judge('~/Other/steamapps/common/Doom')).toMatchObject({ verdict: 'elsewhere' });
    });

    /* review 2026-12-12: a loop or an unreadable folder at a root threw out of the daemon */
    it('SETTINGS-43: leaves out a game folder that is a loop of links, refusing a plugin needing it', () => {
        fs.rmSync(at('ROMs'), { recursive: true });
        link('ROMs', at('ROMs'));
        const { pc, lines } = rootsOf();
        expect(pc.folders).not.toContain(at('ROMs'));
        expect(lines.join('\n')).toMatch(/left out .*ROMs.*more than 40 links/);
        expect(judge('~/ROMs/n64')).toEqual({
            verdict: 'forbidden',
            reason: expect.stringMatching(/^asks to read ~\/ROMs\/n64, which can't be read/),
        });
    });

    it.skipIf(process.getuid?.() === 0)(
        "SETTINGS-43: leaves out a vdf that can't be read, refusing a plugin whose library it lists",
        () => {
            fs.writeFileSync(at(VDF), '"libraryfolders" {}');
            fs.chmodSync(at(VDF), 0o000);
            fs.mkdirSync(at('Other/steamapps/common/Doom'), { recursive: true });
            const { pc, lines } = rootsOf();
            expect(pc.dropped).toEqual([{ folder: at(VDF), reason: "can't be read (EACCES)" }]);
            expect(lines.join('\n')).toMatch(/libraryfolders\.vdf: can't be read/);
            expect(judge('~/Other/steamapps/common/Doom')).toEqual({
                verdict: 'forbidden',
                reason: expect.stringMatching(/needs ~\/.*libraryfolders\.vdf: can't be read/),
            });
            /* a folder that needs no Steam library is unaffected */
            expect(judge('~/ROMs/n64')).toMatchObject({ verdict: 'game' });
        },
    );

    it.skipIf(process.getuid?.() === 0)("leaves out a game folder it can't look into", () => {
        fs.mkdirSync(at('retrodeck/roms'), { recursive: true });
        link('retrodeck/roms/n64', at('locked/n64'));
        fs.mkdirSync(at('locked'));
        fs.chmodSync(at('locked'), 0o000);
        try {
            expect(() => rootsOf()).not.toThrow();
            expect(judge('~/retrodeck/roms/n64')).toEqual({
                verdict: 'forbidden',
                reason: expect.stringMatching(/can't be read: .*EACCES/),
            });
        } finally {
            fs.chmodSync(at('locked'), 0o755);
        }
    });

    it('logs a vdf that names no library, naming the file; a missing one is quiet', () => {
        expect(rootsOf().lines).toEqual([]);
        fs.writeFileSync(at(VDF), 'not keyvalues at all');
        expect(rootsOf().lines).toEqual([
            `[plugins] Steam's library list ${at(VDF)} names no library ("path"): left out`,
        ]);
    });

    /* review 2026-12-12: the never-readable places were compared as written */
    it('SETTINGS-41: refuses Steam moved into ~/Games by a link, its logins and its holder', () => {
        fs.mkdirSync(at('Games/Steam/userdata'), { recursive: true });
        fs.mkdirSync(at('Games/Steam/config'));
        fs.rmSync(at('.local/share/Steam'), { recursive: true });
        link('.local/share/Steam', at('Games/Steam'));
        expect(judge('~/Games/Steam/userdata')).toEqual({
            verdict: 'forbidden',
            reason: "asks to read ~/Games/Steam/userdata: that's Steam's settings and logins",
        });
        expect(judge('~/Games/Steam')).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/holds Steam's settings and logins/),
        });
        expect(judge('~/Games/Doom')).toMatchObject({ verdict: 'game' });
    });

    /* review 2026-12-12: a game folder linked into ~/.local/share made every messenger's and
     * password manager's data the never-readable list doesn't name a game folder */
    it.each([
        ['.local/share', 'TelegramDesktop/tdata'],
        ['.var/app', 'org.keepassxc.KeePassXC'],
        ['.config', 'discord'],
    ])('SETTINGS-41: leaves out ~/Games when a link puts it in ~/%s', (hidden, inside) => {
        fs.mkdirSync(at(`${hidden}/${inside}`), { recursive: true });
        fs.rmdirSync(at('Games'));
        link('Games', at(hidden));
        const { pc } = rootsOf();
        expect(pc.folders).not.toContain(at(hidden));
        expect(pc.dropped).toContainEqual({
            folder: at(hidden),
            reason: 'leads where no plugin may read: a link puts it in a hidden part of your home folder',
        });
        expect(judge(`~/Games/${inside}`)).toMatchObject({ verdict: 'forbidden' });
    });

    /* #341: SoH 9.3's AppImage keeps a new install's files in $XDG_DATA_HOME/soh */
    it("SETTINGS-142: keeps Ship of Harkinian's own folder, and nothing beside it under ~/.local/share", () => {
        fs.mkdirSync(at('.local/share/soh/mods'), { recursive: true });
        fs.mkdirSync(at('.local/share/other'), { recursive: true });
        expect(rootsOf().pc.folders).toContain(at('.local/share/soh'));
        expect(judge('~/.local/share/soh')).toMatchObject({ verdict: 'game' });
        expect(judge('~/.local/share/soh', ['mods'])).toMatchObject({ verdict: 'game' });
        expect(judge('~/.local/share/other')).toMatchObject({ verdict: 'elsewhere' });
        /* it holds the keyrings, so it is refused outright */
        expect(judge('~/.local/share')).toMatchObject({ verdict: 'forbidden' });
    });

    it('SETTINGS-143: a link out of that folder is judged where it leads, and never readable still wins', () => {
        fs.mkdirSync(at('.local/share/soh'), { recursive: true });
        link('.local/share/soh/keys', at('.ssh'));
        link('.local/share/soh/other', at('.local/share/Steam'));
        expect(judge('~/.local/share/soh/keys')).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/SSH keys/),
        });
        expect(judge('~/.local/share/soh/other')).not.toMatchObject({ verdict: 'game' });
        /* the folder itself led by a link into a hidden folder is left out, as ~/Games is */
        fs.rmSync(at('.local/share/soh'), { recursive: true });
        fs.mkdirSync(at('.local/share/telegram'));
        link('.local/share/soh', at('.local/share/telegram'));
        const { pc } = rootsOf();
        expect(pc.folders).not.toContain(at('.local/share/telegram'));
        expect(judge('~/.local/share/soh')).not.toMatchObject({ verdict: 'game' });
    });

    it('SETTINGS-143: $XDG_DATA_HOME elsewhere is not read; the same place is the same folder', () => {
        const before = process.env.XDG_DATA_HOME;
        try {
            fs.mkdirSync(at('data/soh'), { recursive: true });
            process.env.XDG_DATA_HOME = at('data');
            expect(judge('~/data/soh')).toMatchObject({ verdict: 'elsewhere' });
            fs.mkdirSync(at('.local/share/soh'), { recursive: true });
            process.env.XDG_DATA_HOME = at('.local/share');
            expect(judge('~/.local/share/soh')).toMatchObject({ verdict: 'game' });
        } finally {
            if (before === undefined) delete process.env.XDG_DATA_HOME;
            else process.env.XDG_DATA_HOME = before;
        }
    });

    it("SETTINGS-40: keeps ChimeraOS's content folder, hidden where it is meant to be", () => {
        fs.mkdirSync(at('.local/share/chimera/content/n64'), { recursive: true });
        expect(rootsOf().pc.folders).toContain(at('.local/share/chimera/content'));
        expect(judge('~/.local/share/chimera/content/n64')).toMatchObject({ verdict: 'game' });
    });

    it('a dropped folder is named on screens as ~/… or its last part; the journal has the path', () => {
        const media = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-locked-')));
        try {
            fs.mkdirSync(path.join(media, 'n64'));
            fs.chmodSync(media, 0o000);
            fs.rmSync(at('ROMs'), { recursive: true });
            link('ROMs', path.join(media, 'n64'));
            const { pc, lines } = rootsOf();
            const reasons = pc.dropped.map(d => d.reason).join('\n');
            if (process.getuid?.() !== 0) {
                expect(reasons).toMatch(new RegExp(`can't be read: …/n64 \\(EACCES\\)`));
                expect(reasons).not.toContain(media);
                expect(lines.join('\n')).toContain(media);
                expect(judge('~/ROMs/n64').verdict).toBe('forbidden');
                expect(JSON.stringify(judge('~/ROMs/n64'))).not.toContain(media);
            }
        } finally {
            fs.chmodSync(media, 0o755);
            fs.rmSync(media, { recursive: true, force: true });
        }
    });

    it('SETTINGS-41: refuses ~/.ssh where a link put it, in a game folder', () => {
        fs.renameSync(at('.ssh'), at('Games/keys'));
        link('.ssh', at('Games/keys'));
        expect(judge('~/Games/keys')).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/your SSH keys/),
        });
        expect(judge('~/Games')).toMatchObject({ verdict: 'forbidden' });
    });
});

describe('judgeInputFolder', () => {
    it.each([
        '~/ROMs/n64',
        '~/.local/share/Steam/steamapps/common/Doom',
        '~/.steam/steam/steamapps/common/Doom',
        '~/retrodeck/roms/n64',
    ])('SETTINGS-40: allows %s', folder => {
        fs.mkdirSync(at('.steam'), { recursive: true });
        link('.steam/steam', at('.local/share/Steam'));
        expect(judge(folder)).toMatchObject({ verdict: 'game' });
    });

    it('SETTINGS-42, SETTINGS-43: refuses a game folder that is a link to ~/.ssh, saying so', () => {
        link('Games/keys', at('.ssh'));
        expect(judge('~/Games/keys')).toEqual({
            verdict: 'forbidden',
            reason: "asks to read ~/Games/keys, a link to ~/.ssh: that's your SSH keys",
        });
    });

    it('SETTINGS-42: refuses a named subfolder that leads out of the game folder', () => {
        link('ROMs/n64/mods', at('.ssh'));
        expect(judge('~/ROMs/n64', ['mods'])).toEqual({
            verdict: 'forbidden',
            reason: "asks to read ~/ROMs/n64/mods, a link to ~/.ssh: that's your SSH keys",
        });
    });

    it('SETTINGS-42: refuses a game folder linked to the home folder itself', () => {
        link('Games/all', home);
        expect(judge('~/Games/all')).toEqual({
            verdict: 'forbidden',
            reason: 'asks to read ~/Games/all, a link to ~: your whole home folder',
        });
    });

    it('SETTINGS-41: refuses Steam settings and a bare home folder as written', () => {
        expect(judge('~/.local/share/Steam/userdata')).toEqual({
            verdict: 'forbidden',
            reason: "asks to read ~/.local/share/Steam/userdata: that's Steam's settings and logins",
        });
        expect(judge('~')).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/your whole home folder/),
        });
    });

    /* the maintainer's call on review, 2026-12-12: an SD card is no reason to refuse the plugin */
    it('SETTINGS-43: a ROM folder linked to an SD card is elsewhere: not offered, not refused', () => {
        const sd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-media-')));
        try {
            fs.rmSync(at('ROMs/n64'), { recursive: true });
            link('ROMs/n64', sd);
            /* review 2026-12-12: a screen is told only the target's last part, not the PC's
             * mount points */
            expect(judge('~/ROMs/n64')).toEqual({
                verdict: 'elsewhere',
                reason: expect.stringMatching(
                    new RegExp(
                        `^asks to read ~/ROMs/n64, a link to …/${path.basename(sd)}: not a game folder`,
                    ),
                ),
            });
        } finally {
            fs.rmSync(sd, { recursive: true, force: true });
        }
    });
});
