import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PluginManifestSchema } from '@gameslate/sdk';
import { describe, expect, it, vi } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import {
    gameFolderRoots,
    judgeInputFolder,
    pluginFolderProblem,
    refreshKnownFolders,
} from '../game-folders/game-folders.js';
import { offeredFolders, readableInputs, unofferedFolders } from '../game-folders/input-folders.js';
import { fakeDisk } from '../testing/fake-windows-disk.js';
import { windowsHost } from './folders.js';
import {
    cantTellText,
    JSON_STRING_FUNCTION,
    KNOWN_FOLDERS_TIMEOUT_MS,
    KnownFoldersLookup,
    LOOKUP_ARGS,
    LOOKUP_COMMAND,
    lookUpKnownFolders,
    lookupFailureText,
    nodeRunner,
    parseLookupAnswer,
    powershellPath,
    thisPcKnownFolders,
    type KnownFoldersState,
    type RunOutcome,
    type Runner,
} from './known-folders.js';

const HOME = 'C:\\Users\\Bob';
const ENV = { SystemRoot: 'C:\\Windows' };
const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';

/* what the command prints: Base64 of UTF-8 JSON */
const EMPTY = {
    desktop: '',
    documents: '',
    pictures: '',
    music: '',
    videos: '',
    downloads: '',
    steamPath: '',
    steamInstallPath: '',
};
const printed = (answer: Partial<typeof EMPTY>): string =>
    Buffer.from(JSON.stringify({ ...EMPTY, ...answer }), 'utf8').toString('base64');
const exited = (stdout: string, code: number | null = 0, stderr = ''): RunOutcome => ({
    kind: 'exited',
    code,
    stdout,
    stderr,
});

/* a runner answering `outcome`, recording what it was asked */
function runnerOf(outcome: RunOutcome) {
    const calls: Array<{ program: string; args: readonly string[]; timeoutMs: number }> = [];
    const run: Runner = (program, args, timeoutMs) => {
        calls.push({ program, args, timeoutMs });
        return Promise.resolve(outcome);
    };
    return { run, calls };
}

const KNOWN = (ownFiles: string[] = [], steam: string[] = []): KnownFoldersState => ({
    kind: 'known',
    folders: { ownFiles, steam },
});

describe('the lookup (FILES-18)', () => {
    it("runs Windows' own PowerShell by its full path, the fixed command, a 30-second limit", async () => {
        const { run, calls } = runnerOf(exited(printed({})));
        await lookUpKnownFolders(ENV, run, () => {});
        expect(calls).toEqual([
            {
                program: POWERSHELL,
                args: [
                    '-NoProfile',
                    '-NonInteractive',
                    '-NoLogo',
                    '-EncodedCommand',
                    LOOKUP_COMMAND,
                ],
                timeoutMs: KNOWN_FOLDERS_TIMEOUT_MS,
            },
        ]);
        expect(KNOWN_FOLDERS_TIMEOUT_MS).toBe(30_000);
        expect(LOOKUP_ARGS.at(-1)).toBe(LOOKUP_COMMAND);
        /* never a PATH search: no SystemRoot, no PowerShell */
        expect(powershellPath({})).toBeNull();
        expect(powershellPath({ SystemRoot: 'Windows' })).toBeNull();
    });

    /* a runner whose PowerShell takes `tookMs` to answer: stopped, as nodeRunner stops it, when
     * that's over the limit it was given */
    const startingIn =
        (tookMs: number): Runner =>
        (_program, _args, timeoutMs) =>
            Promise.resolve(tookMs > timeoutMs ? { kind: 'timed-out' } : exited(printed({})));

    it('the runner is given room for a cold PowerShell over 10 s; past 30 s fails closed (FILES-19, #77)', async () => {
        /* GitHub's Windows runner took over 10 s once (#77); 2-6 s is usual there */
        expect(await lookUpKnownFolders(ENV, startingIn(12_000), () => {})).toEqual(KNOWN());
        expect(await lookUpKnownFolders(ENV, startingIn(29_999), () => {})).toEqual(KNOWN());
        const lines: string[] = [];
        expect(await lookUpKnownFolders(ENV, startingIn(30_001), l => lines.push(l))).toEqual({
            kind: 'failed',
            failure: { why: 'timed-out' },
        });
        expect(lines).toEqual(['[folders] PowerShell took over 30000 ms: stopped']);
    });

    it('the command calls .NET only: no cmdlet, no alias, no path or text of anyone’s', () => {
        const script = Buffer.from(LOOKUP_COMMAND, 'base64').toString('utf16le');
        expect(script).toMatchSnapshot();
        /* a cmdlet is Verb-Noun; aliases for the common ones, as whole words */
        expect(script).not.toMatch(/\b[A-Za-z]+-[A-Za-z]+\b/);
        expect(script).not.toMatch(
            /(^|[\s;(|])(%|\?|echo|write|select|where|foreach-object|gci|ls|dir|cat|iex|irm|iwr|gp|gpv)(\s|$)/im,
        );
        expect(script).toContain("[Environment]::GetFolderPath('MyDocuments')");
        expect(script).toContain('{374DE290-123F-4565-9164-39C4925E467B}');
        expect(script).toContain("OpenSubKey('Software\\Valve\\Steam')");
        expect(script).toContain("OpenSubKey('SOFTWARE\\WOW6432Node\\Valve\\Steam')");
        expect(script).not.toMatch(/Users|Bob/);
    });

    it('a local device path to a drive is the drive path', async () => {
        const { run } = runnerOf(
            exited(printed({ documents: '\\\\?\\D:\\Docs', music: '\\\\.\\E:\\Music' })),
        );
        expect(await lookUpKnownFolders(ENV, run, () => {})).toEqual(
            KNOWN(['D:\\Docs', 'E:\\Music']),
        );
    });

    it('a non-ASCII path comes through whole', async () => {
        const docs = 'D:\\Usuário\\Documentos 文書';
        const { run } = runnerOf(exited(`${printed({ documents: docs })}\r\n`));
        expect(await lookUpKnownFolders(ENV, run, () => {})).toEqual(KNOWN([docs]));
    });

    it('lists every folder Windows names, and Steam from both registry values', async () => {
        const { run } = runnerOf(
            exited(
                printed({
                    desktop: 'C:\\Users\\Bob\\Desktop',
                    documents: 'D:\\Docs',
                    pictures: 'E:\\OneDrive - Contoso\\Pictures',
                    music: 'C:\\Users\\Bob\\Music',
                    videos: 'C:\\Users\\Bob\\Videos',
                    downloads: 'F:\\Downloads',
                    steamPath: 'd:/games/valve',
                    steamInstallPath: 'C:\\Program Files (x86)\\Steam',
                }),
            ),
        );
        expect(await lookUpKnownFolders(ENV, run, () => {})).toEqual(
            KNOWN(
                [
                    'C:\\Users\\Bob\\Desktop',
                    'D:\\Docs',
                    'E:\\OneDrive - Contoso\\Pictures',
                    'C:\\Users\\Bob\\Music',
                    'C:\\Users\\Bob\\Videos',
                    'F:\\Downloads',
                ],
                ['d:/games/valve', 'C:\\Program Files (x86)\\Steam'],
            ),
        );
    });

    it('an empty value adds nothing; a share adds nothing and is logged', async () => {
        const lines: string[] = [];
        const { run } = runnerOf(
            exited(printed({ documents: '\\\\nas\\docs', steamPath: '//nas/steam' })),
        );
        expect(await lookUpKnownFolders(ENV, run, l => lines.push(l))).toEqual(KNOWN());
        expect(lines.join('\n')).toContain('\\\\nas\\docs');
        expect(lines.join('\n')).toContain('//nas/steam');
    });

    const failures: Array<[string, RunOutcome, string]> = [
        [
            'PowerShell is missing',
            { kind: 'not-started', code: 'ENOENT' },
            "PowerShell didn't start",
        ],
        [
            'Windows refuses to start it',
            { kind: 'not-started', code: 'EACCES' },
            'it was blocked by a policy',
        ],
        [
            'Windows forbids starting it',
            { kind: 'not-started', code: 'EPERM' },
            'it was blocked by a policy',
        ],
        [
            'an administrator',
            exited('', 1, 'This app has been disabled by your system administrator.'),
            'it was blocked by a policy',
        ],
        [
            'a policy that disables it',
            exited('', 1, 'Running scripts is disabled by policy.'),
            'it was blocked by a policy',
        ],
        [
            'the script taken for malware (AMSI)',
            exited('', 1, 'This script contains malicious content and has been blocked.'),
            'it was blocked by a policy',
        ],
        [
            'a local device path to a share',
            exited(printed({ documents: '\\\\?\\UNC\\nas\\docs' })),
            "it named a place that isn't a folder path",
        ],
        [
            "this PC's own admin share, by its loopback address",
            exited(printed({ documents: '\\\\127.0.0.1\\D$\\Documents' })),
            "it named a place that isn't a folder path",
        ],
        [
            "this PC's own admin share, by a dotted name",
            exited(printed({ pictures: '\\\\LOCALHOST.\\D$\\Pictures' })),
            "it named a place that isn't a folder path",
        ],
        [
            "this PC's own admin share",
            exited(printed({ downloads: '\\\\localhost\\D$\\Downloads' })),
            "it named a place that isn't a folder path",
        ],
        ['it runs too long', { kind: 'timed-out' }, 'it took too long'],
        [
            'Constrained Language Mode',
            exited(
                '',
                1,
                'Cannot invoke method. Method invocation is supported only on core types in this language mode.',
            ),
            'it was blocked by a policy',
        ],
        [
            'a group policy',
            exited(
                '',
                1,
                'This program is blocked by group policy. For more information, contact your system administrator.',
            ),
            'it was blocked by a policy',
        ],
        [
            'it fails',
            exited('', 1, 'Exception calling "OpenSubKey" at C:\\Users\\Bob'),
            'it ended with code 1',
        ],
        ['killed', exited('', null), 'it ended with code none'],
        ['not Base64', exited('C:\\Users\\Bob\\Documents'), "its answer couldn't be read"],
        ['nothing printed', exited(''), "its answer couldn't be read"],
        /* Node's Base64 decoder skips what isn't Base64: a garbled answer is refused, not read */
        [
            'Base64 with text in it',
            exited(`${printed({}).slice(0, 8)}$${printed({}).slice(8)}`),
            "its answer couldn't be read",
        ],
        [
            'not JSON',
            exited(Buffer.from('{"documents": C:').toString('base64')),
            "its answer couldn't be read",
        ],
        [
            'not its shape',
            exited(Buffer.from(JSON.stringify({ documents: 'D:\\Docs' })).toString('base64')),
            "its answer couldn't be read",
        ],
        [
            'a value that is no drive path',
            exited(printed({ documents: '%USERPROFILE%\\Documents' })),
            "it named a place that isn't a folder path",
        ],
        [
            'a stream after the drive',
            exited(printed({ steamPath: 'C:\\Steam:hidden' })),
            "it named a place that isn't a folder path",
        ],
    ];
    it.each(failures)(
        '%s: no answer, a fixed reason, nothing of the run on screen',
        async (_, outcome, reason) => {
            const lines: string[] = [];
            const state = await lookUpKnownFolders(ENV, runnerOf(outcome).run, l => lines.push(l));
            if (state.kind !== 'failed') throw new Error(`answered: ${JSON.stringify(state)}`);
            const text = cantTellText(lookupFailureText(state.failure));
            expect(text).toBe(
                `Can't tell where Windows keeps your own files, so no folder is offered for map builds: ${reason}`,
            );
            expect(text).not.toMatch(/Users|Bob|language mode|USERPROFILE|OpenSubKey/);
            expect(lines.length).toBeGreaterThan(0);
        },
    );

    it('with no SystemRoot nothing is started', async () => {
        const { run, calls } = runnerOf(exited(printed({})));
        expect(await lookUpKnownFolders({}, run, () => {})).toEqual({
            kind: 'failed',
            failure: { why: 'not-started' },
        });
        expect(calls).toEqual([]);
    });

    it('parseLookupAnswer refuses an answer with a field it doesn’t know', () => {
        const extra = Buffer.from(JSON.stringify({ ...EMPTY, more: 'x' })).toString('base64');
        expect(parseLookupAnswer(extra, () => {}).kind).toBe('failed');
    });
});

describe("the lookup's state (FILES-19)", () => {
    it('waits for a first answer, keeps the last one while asking again, and recovers', async () => {
        const answers: KnownFoldersState[] = [
            { kind: 'failed', failure: { why: 'timed-out' } },
            KNOWN(['D:\\Docs']),
        ];
        let asked = 0;
        let release = () => {};
        const lookup = new KnownFoldersLookup(
            () =>
                new Promise(resolve => {
                    const answer = answers[asked++];
                    if (!answer) throw new Error('asked too often');
                    release = () => resolve(answer);
                }),
            () => {},
        );
        expect(lookup.current()).toEqual({ kind: 'failed', failure: { why: 'waiting' } });
        expect(
            windowsHost({}, fakeDisk({ folders: [] }), () =>
                lookup.current(),
            ).buildFoldersProblem(),
        ).toBe(cantTellText("it hasn't answered yet"));
        const first = lookup.refresh();
        /* asked again meanwhile: the same lookup */
        expect(lookup.refresh()).toBe(first);
        release();
        await first;
        expect(lookup.current()).toEqual(answers[0]);
        const second = lookup.refresh();
        expect(lookup.current()).toEqual(answers[0]);
        release();
        await second;
        expect(lookup.current()).toEqual(answers[1]);
        expect(asked).toBe(2);
    });

    it('a lookup that throws leaves no answer, and says so', async () => {
        const lines: string[] = [];
        const lookup = new KnownFoldersLookup(
            () => Promise.reject(new Error('boom')),
            l => lines.push(l),
        );
        await lookup.refresh();
        expect(lookup.current()).toEqual({ kind: 'failed', failure: { why: 'internal' } });
        expect(lookupFailureText({ why: 'internal' })).toBe("GameSlate's own check failed");
        expect(lines.join('\n')).toContain('boom');
    });

    it('Windows asks; Linux and macOS never ask', async () => {
        const refresh = vi.spyOn(thisPcKnownFolders, 'refresh').mockResolvedValue();
        await refreshKnownFolders('win32');
        expect(refresh).toHaveBeenCalledTimes(1);
        refresh.mockClear();
        await refreshKnownFolders('linux');
        await refreshKnownFolders('darwin');
        expect(refresh).not.toHaveBeenCalled();
        expect(posixHost.buildFoldersProblem()).toBeNull();
        refresh.mockRestore();
    });
});

type Disk = Parameters<typeof fakeDisk>[0];
const DISK: Disk = {
    folders: [`${HOME}\\Games\\PSX`, 'D:\\Docs\\saves', 'D:\\Data', 'D:\\Games\\Valve\\config'],
    links: { [`${HOME}\\Games\\docs`]: 'D:\\Docs', [`${HOME}\\Games\\data`]: 'D:\\Data' },
};
const pcWith = (known: KnownFoldersState, env: Record<string, string> = {}, disk: Disk = DISK) =>
    gameFolderRoots(
        HOME,
        () => {},
        windowsHost(env, fakeDisk(disk), () => known),
    );
const judged = (folder: string, known: KnownFoldersState, disk: Disk = DISK) =>
    judgeInputFolder(folder, [], pcWith(known, {}, disk));

describe("Windows' own folders where Windows says they are (FILES-17)", () => {
    it('a moved Documents is refused, and so is a game folder leading to what holds it', () => {
        const known = KNOWN(['D:\\Docs']);
        expect(judged('~/Games/docs', known)).toEqual({
            verdict: 'forbidden',
            reason: "asks to read ~/Games/docs, a link to …/Docs: that's your own files",
        });
        const holder = fakeDisk({ ...DISK, links: { [`${HOME}\\Games\\d`]: 'D:\\' } });
        expect(
            judgeInputFolder(
                '~/Games/d',
                [],
                gameFolderRoots(
                    HOME,
                    () => {},
                    windowsHost({}, holder, () => known),
                ),
            ).verdict,
        ).toBe('forbidden');
        /* without Windows' answer it was a game folder: the answer is what refuses it */
        expect(judged('~/Games/docs', KNOWN()).verdict).not.toBe('forbidden');
    });

    it("a game folder linked to a folder holding the player's own files is refused", () => {
        const disk = { ...DISK, folders: [...DISK.folders, 'D:\\Data\\Docs'] };
        expect(judged('~/Games/data', KNOWN(['D:\\Data\\Docs']), disk)).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/: it holds your own files$/),
        });
    });

    it('the defaults stay listed whatever Windows names, Music and Videos among them', () => {
        const never = pcWith(KNOWN(['D:\\Docs', 'D:\\Music']), {
            OneDrive: 'E:\\OneDrive',
            OneDriveConsumer: 'F:\\OneDrive',
            OneDriveCommercial: 'G:\\OneDrive - Contoso',
        })
            .never.filter(n => n.what === 'your own files')
            .map(n => n.folder);
        for (const f of [
            'Documents',
            'Desktop',
            'Downloads',
            'Pictures',
            'Music',
            'Videos',
            'OneDrive',
        ])
            expect(never).toContain(`/c:/users/bob/${f.toLowerCase()}`);
        for (const f of [
            '/d:/docs',
            '/d:/music',
            '/e:/onedrive',
            '/f:/onedrive',
            '/g:/onedrive - contoso',
        ])
            expect(never).toContain(f);
    });
});

describe('no answer: nothing offered for map builds, no plugin refused (FILES-19)', () => {
    const failed: KnownFoldersState = { kind: 'failed', failure: { why: 'blocked' } };
    const location = { label: 'Discs', folders: ['~/Games/PSX', '~/Games/docs'], files: ['*.cue'] };
    const manifest = PluginManifestSchema.parse({
        id: 'p',
        name: 'P',
        version: '1.0.0',
        sdkApi: 5,
        minSdk: '0.15.0',
        code: { file: 'live.js', sha256: '0'.repeat(64) },
        assets: { file: 'assets.js', sha256: '0'.repeat(64) },
        games: [{ id: 'g', title: 'G', inputs: [location] }],
    });

    it('says why, and reads nothing; the plugin still loads', () => {
        const pc = pcWith(failed);
        expect(pc.buildFoldersProblem).toBe(cantTellText('it was blocked by a policy'));
        expect(pluginFolderProblem(manifest, pc)).toBeNull();
        expect(readableInputs('~/Games/PSX', location, pc)).toBe(pc.buildFoldersProblem);
        expect(readableInputs('~/Games/PSX', location, pcWith(KNOWN()))).not.toBe(
            pc.buildFoldersProblem,
        );
    });

    /* Linux's rule on a Linux disk: Windows' is judged on the fake disk above */
    it.skipIf(process.platform === 'win32')(
        'offers no folder and lists none as not offered, on a real disk',
        () => {
            const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-known-')));
            try {
                fs.mkdirSync(path.join(home, 'Games', 'PSX'), { recursive: true });
                fs.writeFileSync(path.join(home, 'Games', 'PSX', 'a.cue'), '');
                fs.mkdirSync(path.join(home, '.ssh'));
                fs.symlinkSync(path.join(home, '.ssh'), path.join(home, 'Games', 'docs'));
                const roots = (problem: string | null) =>
                    gameFolderRoots(home, () => {}, {
                        ...posixHost,
                        buildFoldersProblem: () => problem,
                    });
                expect(offeredFolders(location, roots(null))).toEqual(['~/Games/PSX']);
                expect(unofferedFolders(location, roots(null))).toHaveLength(1);
                const pc = roots(cantTellText('it took too long'));
                expect(offeredFolders(location, pc)).toEqual([]);
                expect(unofferedFolders(location, pc)).toEqual([]);
            } finally {
                fs.rmSync(home, { recursive: true, force: true });
            }
        },
    );

    it('a later answer offers folders again', () => {
        let known: KnownFoldersState = failed;
        const host = windowsHost({}, fakeDisk(DISK), () => known);
        expect(gameFolderRoots(HOME, () => {}, host).buildFoldersProblem).not.toBeNull();
        known = KNOWN(['D:\\Docs']);
        const pc = gameFolderRoots(HOME, () => {}, host);
        expect(pc.buildFoldersProblem).toBeNull();
        expect(judgeInputFolder('~/Games/PSX', [], pc)).toEqual({
            verdict: 'game',
            dir: `${HOME}\\Games\\PSX`,
        });
    });
});

describe('Steam wherever the registry says (FILES-20)', () => {
    const disk = {
        folders: [
            `${HOME}\\Games`,
            'D:\\Games\\Valve\\config',
            'D:\\Games\\Valve\\userdata\\1',
            'D:\\Games\\Valve\\steamapps\\common\\X',
            'E:\\Games\\config',
            'E:\\Games\\steamapps\\common\\X',
            'F:\\Lib\\steamapps\\common\\Y',
        ],
        links: {
            [`${HOME}\\Games\\valve`]: 'D:\\Games\\Valve',
            [`${HOME}\\Games\\cfg`]: 'D:\\Games\\Valve\\config',
            [`${HOME}\\Games\\ud`]: 'D:\\Games\\Valve\\userdata',
            [`${HOME}\\Games\\x`]: 'D:\\Games\\Valve\\steamapps\\common\\X',
            [`${HOME}\\Games\\ex`]: 'E:\\Games\\steamapps\\common\\X',
            [`${HOME}\\Games\\y`]: 'F:\\Lib\\steamapps\\common\\Y',
        },
        texts: {
            'D:\\Games\\Valve\\steamapps\\libraryfolders.vdf':
                '"libraryfolders" { "1" { "path" "F:\\\\Lib" } }',
        },
    };
    const steam = KNOWN([], ['d:/games/valve', 'E:\\Games']);

    it('refuses the install itself, its config and userdata, on any drive; keeps its games', () => {
        expect(judged('~/Games/valve', steam, disk)).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/: it holds Steam's settings and logins$/),
        });
        for (const f of ['~/Games/cfg', '~/Games/ud'])
            expect(judged(f, steam, disk)).toMatchObject({
                verdict: 'forbidden',
                reason: expect.stringMatching(/: that's Steam's settings and logins$/),
            });
        expect(judged('~/Games/x', steam, disk)).toEqual({
            verdict: 'game',
            dir: 'D:\\Games\\Valve\\steamapps\\common\\X',
        });
        /* Steam straight into E:\Games: its games stay game folders */
        expect(judged('~/Games/ex', steam, disk)).toEqual({
            verdict: 'game',
            dir: 'E:\\Games\\steamapps\\common\\X',
        });
        /* its library list is read: the library it names holds game folders */
        expect(judged('~/Games/y', steam, disk)).toEqual({
            verdict: 'game',
            dir: 'F:\\Lib\\steamapps\\common\\Y',
        });
        /* without the registry's answer, none of that was known */
        expect(judged('~/Games/x', KNOWN(), disk).verdict).toBe('elsewhere');
    });

    it('a damaged library list adds no library and is logged', () => {
        const lines: string[] = [];
        const damaged = {
            ...disk,
            texts: { 'D:\\Games\\Valve\\steamapps\\libraryfolders.vdf': '\u0000garbage' },
        };
        const pc = gameFolderRoots(
            HOME,
            l => lines.push(l),
            windowsHost({}, fakeDisk(damaged), () => steam),
        );
        expect(judgeInputFolder('~/Games/y', [], pc).verdict).toBe('elsewhere');
        expect(lines.join('\n')).toContain('libraryfolders.vdf names no library');
    });
});

describe('the runner (FILES-19)', () => {
    /* Node itself as the program: what the runner does with a child, on any system */
    it('stops a run past its limit, and says so', async () => {
        expect(
            await nodeRunner(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], 200),
        ).toEqual({ kind: 'timed-out' });
    }, 30_000);

    it('hands back what the child printed and its code, with no input', async () => {
        const echo = [
            'process.stdout.write("out")',
            'process.stderr.write("err")',
            'process.stdin.on("data", () => process.exit(9))',
            'process.stdin.on("end", () => process.exit(3))',
        ].join(';');
        expect(await nodeRunner(process.execPath, ['-e', echo], 20_000)).toEqual({
            kind: 'exited',
            code: 3,
            stdout: 'out',
            stderr: 'err',
        });
    }, 30_000);

    it("says a program that isn't there didn't start", async () => {
        expect(
            await nodeRunner(path.join(os.tmpdir(), 'no-such-program-files34'), [], 20_000),
        ).toEqual({ kind: 'not-started', code: 'ENOENT' });
    }, 30_000);
});

const LIVE = process.platform === 'win32' && process.env.GAMESLATE_WINDOWS_LIVE === '1';
/* Room for a cold PowerShell on a loaded CI runner: these tests are about Windows' answer, not
 * the production limit, which the injected runners above hold (testing.md, "Time under load") */
const LIVE_ROOM_MS = 120_000;
const LIVE_TEST_TIMEOUT_MS = 180_000;
const roomyRunner: Runner = (program, args) => nodeRunner(program, args, LIVE_ROOM_MS);

describe.runIf(LIVE)("Windows' own answer (GAMESLATE_WINDOWS_LIVE=1, on Windows)", () => {
    it(
        'Windows PowerShell answers, and its Documents is refused',
        async () => {
            const lines: string[] = [];
            const started = performance.now();
            const state = await lookUpKnownFolders(process.env, roomyRunner, l => lines.push(l));
            /* how long this runner's cold start took, to see one creep towards the limit */
            const tookMs = Math.round(performance.now() - started);
            if (state.kind !== 'known')
                throw new Error(`${JSON.stringify(state)} after ${tookMs} ms\n${lines.join('\n')}`);
            const docs = state.folders.ownFiles.find(
                f => fs.existsSync(f) && /Documents$/i.test(f),
            );
            if (!docs) throw new Error(`no Documents in ${JSON.stringify(state.folders)}`);
            const pc = gameFolderRoots(
                os.homedir(),
                () => {},
                windowsHost(process.env, undefined, () => state),
            );
            expect(pc.buildFoldersProblem).toBeNull();
            expect(
                pc.never.some(
                    n => n.what === 'your own files' && pc.host.ruleForm(docs) === n.folder,
                ),
            ).toBe(true);
            expect(path.win32.isAbsolute(docs)).toBe(true);
        },
        LIVE_TEST_TIMEOUT_MS,
    );

    it(
        "the command's JSON strings carry any name whole: accents, CJK, a surrogate pair",
        async () => {
            const name = 'C:\\Users\\Usuário\\文書 😀 "x"';
            const literal = name.replace(/'/g, "''");
            const script = `${JSON_STRING_FUNCTION}\n[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((J '${literal}'))))`;
            const program = powershellPath(process.env);
            if (program === null) throw new Error('no SystemRoot');
            const ran = await nodeRunner(
                program,
                [
                    '-NoProfile',
                    '-NonInteractive',
                    '-NoLogo',
                    '-EncodedCommand',
                    Buffer.from(script, 'utf16le').toString('base64'),
                ],
                LIVE_ROOM_MS,
            );
            if (ran.kind !== 'exited') throw new Error(ran.kind);
            expect(JSON.parse(Buffer.from(ran.stdout.trim(), 'base64').toString('utf8'))).toBe(
                name,
            );
        },
        LIVE_TEST_TIMEOUT_MS,
    );
});
