import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import listFile from './windows-programs.json' with { type: 'json' };
import { KNOWN_PLUGINS, type KnownEntry } from '../install/known-plugins.js';
import {
    programsNamed,
    usableWindowsPrograms,
    WINDOWS_PROGRAMS,
    windowsProgramProblems,
    WindowsProgramSchema,
    type WindowsProgram,
} from './windows-programs.js';

const BUILD = '8a9aa6d976cb69489e87c4330cf86369';
const HASH = (c: string) => c.repeat(64);

/* a known plugin as the release pins it, with a program build listed for a made-up game */
const base = KNOWN_PLUGINS[0];
if (base === undefined) throw new Error('the core pins no plugin');
const game = base.manifest.games[0];
if (game === undefined) throw new Error(`${base.id} lists no game`);
const baseCode = base.manifest.code;
if (baseCode === undefined) throw new Error(`${base.id} has no code`);
const known: KnownEntry = {
    ...base,
    manifest: {
        ...base.manifest,
        code: { ...baseCode, sha256: HASH('a') },
        wasm: [{ file: 'x.wasm', sha256: HASH('b') }],
        games: [
            {
                ...game,
                id: 'fake-game',
                builds: [{ id: BUILD, name: 'fake.exe', kind: 'program' }],
            },
        ],
    },
};

const entry = (changes: Partial<WindowsProgram> = {}): WindowsProgram =>
    WindowsProgramSchema.parse({
        pluginId: base.id,
        gameId: 'fake-game',
        exeName: 'fake.exe',
        buildId: BUILD,
        sha256: HASH('c'),
        liveCodeSha256: HASH('a'),
        wasmSha256: [HASH('b')],
        antiCheat: 'none',
        loadsSteamClient: false,
        checked: { source: 'the maintainer, by hand', date: '2026-12-26' },
        ...changes,
    });
const problems = (list: WindowsProgram[]) => windowsProgramProblems(list, [known]);

describe('WINGAME-01: the core lists the PC games it reads, by hand', () => {
    it('WINGAME-01: the shipped list is valid against the pinned plugins, and holds only what a reviewer added', () => {
        expect(WINDOWS_PROGRAMS).toEqual(z.array(WindowsProgramSchema).parse(listFile));
    });

    it('WINGAME-01: a valid entry has no problem, and is found by its file name in any letter case', () => {
        expect(problems([entry()])).toEqual([]);
        expect(programsNamed('FAKE.EXE', [entry()])).toHaveLength(1);
        expect(programsNamed('other.exe', [entry()])).toEqual([]);
    });

    it.each([
        ['a path for a file name', { exeName: 'C:\\Games\\fake.exe' }],
        ['a name not ending in .exe', { exeName: 'fake' }],
        ['a build id of the wrong length', { buildId: 'abc' }],
        ['a hash in capitals', { sha256: HASH('C') }],
        ['an unknown field', { extra: 1 }],
        ['no source for the check', { checked: { source: '', date: '2026-12-26' } }],
    ])('WINGAME-01: %s is refused when the list is read', (_name, changes) => {
        expect(() => entry(changes as Partial<WindowsProgram>)).toThrow();
    });
});

describe('WINGAME-03: tests refuse a list that could get a player banned or read a browser', () => {
    it.each([
        ['a never-readable name', 'chrome.exe', /never-readable/],
        ['a browser in another letter case', 'FireFox.exe', /never-readable/],
        ['RetroArch', 'retroarch.exe', /emulator's name/],
        ['DuckStation', 'duckstation-qt-x64-ReleaseLTCG.exe', /emulator's name/],
        ['Dolphin', 'dolphin.exe', /emulator's name/],
        ['Xenia', 'xenia.exe', /emulator's name/],
    ])('WINGAME-03: %s is refused', (_name, exeName, why) => {
        expect(problems([entry({ exeName })]).join()).toMatch(why);
    });

    it('WINGAME-03: two entries for one build are refused, whatever file name each gives', () => {
        expect(problems([entry(), entry()]).join()).toMatch(/listed twice/);
        expect(problems([entry(), entry({ exeName: 'other.exe' })]).join()).toMatch(/listed twice/);
    });

    it('WINGAME-03: a Unity program, whose build has game code beside it, is refused', () => {
        const unity: KnownEntry = {
            ...known,
            manifest: {
                ...known.manifest,
                games: [
                    {
                        ...known.manifest.games[0]!,
                        builds: [
                            {
                                id: BUILD,
                                name: 'u.exe',
                                kind: 'program',
                                gameCodeSha1: ['e'.repeat(40)],
                            },
                        ],
                    },
                ],
            },
        };
        expect(windowsProgramProblems([entry()], [unity]).join()).toMatch(/Unity program/);
    });

    it.each(['Ship of Harkinian 9.3.3', 'fake', 'fake.exe.txt', ''])(
        'WINGAME-21: a manifest build named %j is refused: the rule that an update’s Allow never covers a Windows program goes by the name ending .exe',
        name => {
            const named: KnownEntry = {
                ...known,
                manifest: {
                    ...known.manifest,
                    games: [
                        {
                            ...known.manifest.games[0]!,
                            builds: [{ id: BUILD, name, kind: 'program' }],
                        },
                    ],
                },
            };
            expect(windowsProgramProblems([entry()], [named]).join()).toMatch(/not named \*\.exe/);
            const said: string[] = [];
            expect(usableWindowsPrograms([entry()], [named], l => void said.push(l))).toEqual([]);
            expect(said.join()).toMatch(/not named \*\.exe/);
        },
    );

    it("WINGAME-21: a build named in capitals, FAKE.EXE, passes (Windows' own letter case)", () => {
        const caps: KnownEntry = {
            ...known,
            manifest: {
                ...known.manifest,
                games: [
                    {
                        ...known.manifest.games[0]!,
                        builds: [{ id: BUILD, name: 'FAKE.EXE', kind: 'program' }],
                    },
                ],
            },
        };
        expect(windowsProgramProblems([entry()], [caps])).toEqual([]);
    });

    it('WINGAME-01: at run time an entry with a problem is left out and said, and the rest is used', () => {
        const said: string[] = [];
        const say = (line: string) => void said.push(line);
        const bad = { ...entry(), antiCheat: 'present' };
        expect(usableWindowsPrograms([bad], [known], say)).toEqual([]);
        expect(said.join()).toMatch(/antiCheat: none/);
        said.length = 0;
        const other = entry({ exeName: 'other.exe', buildId: 'c'.repeat(32) });
        expect(usableWindowsPrograms([{ nonsense: 1 }, entry(), other], [known], say)).toEqual([
            entry(),
        ]);
        expect(said.join()).toMatch(/entry 1 is left out/);
        expect(said.join()).toMatch(/other\.exe is left out/);
        expect(usableWindowsPrograms('not a list', [known], say)).toEqual([]);
        expect(usableWindowsPrograms([entry()], [known], say)).toHaveLength(1);
    });

    it('WINGAME-01: both entries of a build listed twice are left out', () => {
        const said: string[] = [];
        const twin = entry({ exeName: 'twin.exe' });
        expect(usableWindowsPrograms([entry(), twin], [known], l => void said.push(l))).toEqual([]);
        expect(said.join()).toMatch(/listed twice/);
    });

    it('WINGAME-01: the shipped list file has no problem (a running daemon would only drop it; the test fails)', () => {
        const file = z.array(WindowsProgramSchema).parse(listFile);
        expect(windowsProgramProblems(file)).toEqual([]);
    });

    it('WINGAME-03: an entry the pinned manifest does not list is refused: its plugin, game or build', () => {
        expect(problems([entry({ pluginId: 'not-pinned' })]).join()).toMatch(
            /don't list that plugin/,
        );
        expect(problems([entry({ gameId: 'other-game' })]).join()).toMatch(
            /don't list that plugin/,
        );
        expect(problems([entry({ buildId: '0'.repeat(32) })]).join()).toMatch(
            /lists no program build/,
        );
    });

    it('WINGAME-03: a build the manifest lists as an image is no program', () => {
        const asImage: KnownEntry = {
            ...known,
            manifest: {
                ...known.manifest,
                games: [
                    {
                        ...known.manifest.games[0]!,
                        builds: [{ id: BUILD, name: 'N', kind: 'image', sha1: 'd'.repeat(40) }],
                    },
                ],
            },
        };
        expect(windowsProgramProblems([entry()], [asImage]).join()).toMatch(
            /lists no program build/,
        );
    });

    it.each(['present', 'unknown'] as const)('WINGAME-03: antiCheat %s is refused', antiCheat => {
        expect(problems([entry({ antiCheat })]).join()).toMatch(/antiCheat: none/);
    });

    it('GAMECODE-02: a game whose file differs from the reviewed one is reported, the other files unchanged', () => {
        /* the manifest's file for the game has another hash than the one reviewed; the
         * WebAssembly modules are the reviewed ones */
        const changed: KnownEntry = {
            ...known,
            manifest: { ...known.manifest, code: { ...baseCode, sha256: HASH('d') } },
        };
        expect(windowsProgramProblems([entry()], [changed])).toEqual([
            'fake.exe (' +
                base.id +
                ', fake-game): the live code differs from the one that was reviewed',
        ]);
        expect(windowsProgramProblems([entry({ liveCodeSha256: HASH('d') })], [changed])).toEqual(
            [],
        );
    });

    it('WINGAME-23: an entry that doesn’t say whether the program loads Steam’s client library is not valid', () => {
        const { loadsSteamClient: _said, ...without } = entry();
        expect(WindowsProgramSchema.safeParse(without).success).toBe(false);
        expect(WindowsProgramSchema.safeParse({ ...without, loadsSteamClient: 'no' }).success).toBe(
            false,
        );
        expect(entry({ loadsSteamClient: true }).loadsSteamClient).toBe(true);
    });

    it('WINGAME-01: a pinned release whose live code or WebAssembly differs from the reviewed one is refused', () => {
        expect(problems([entry({ liveCodeSha256: HASH('e') })]).join()).toMatch(
            /live code differs/,
        );
        /* one module, another hash: the same count as the reviewed one */
        expect(problems([entry({ wasmSha256: [HASH('f')] })]).join()).toMatch(
            /WebAssembly modules differ/,
        );
        expect(problems([entry({ wasmSha256: [] })]).join()).toMatch(/WebAssembly modules differ/);
        expect(problems([entry({ wasmSha256: [HASH('b'), HASH('f')] })]).join()).toMatch(/differ/);
    });
});
