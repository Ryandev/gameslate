import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readBk2 } from './bk2.js';
import { type BizhawkHost, nodeRunFiles } from './bizhawk-run.js';
import { sha1 } from './tas-run.js';
import { runDrive } from '../drive.js';
import type { M64Movie } from './m64.js';
import { bk2Header, inputLog, m64ToBk2, storedZip } from './m64-bk2.js';
import { convertM64, describeReport, inexactPath, pollLua, runM64Pass } from './m64-run.js';

let root = '';
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const MOVIE: M64Movie = {
    viCount: 100,
    rerecords: 0,
    romName: 'F-ZERO X',
    romCrc: Buffer.alloc(4),
    country: 0x45,
    author: 'Lord Tom',
    description: 'Death Race',
    samples: [
        { x: 0, y: 0, buttons: new Set(['Start']) },
        'reset',
        { x: 5, y: 0, buttons: new Set() },
    ],
};

/** A Windows whose BizHawk, when it runs the pass, writes what the script would. */
function fakeHost(written: { log: string; frames: string }, others: number[] = []) {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'm64-'));
    const seen: { args: string[]; samples: string; lua: string } = {
        args: [],
        samples: '',
        lua: '',
    };
    let running = false;
    const host: BizhawkHost = {
        gameslateDir: () => path.join(root, 'GameSlate'),
        windowsPath: p => `W:${p}`,
        release: tag => ({
            tag_name: tag,
            assets: [
                {
                    name: `BizHawk-${tag}-win-x64.zip`,
                    browser_download_url: `https://example.com/${tag}.zip`,
                },
            ],
        }),
        install: (_, dir) => {
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'EmuHawk.exe'), 'MZ');
        },
        start: (_, args) => {
            running = true;
            seen.args = [...args];
            const lua = args.find(a => a.startsWith('--lua='))?.slice('--lua=W:'.length) ?? '';
            const out = path.dirname(lua);
            seen.lua = fs.readFileSync(lua, 'utf8');
            seen.samples = fs.readFileSync(path.join(out, 'samples.txt'), 'utf8');
            fs.writeFileSync(path.join(out, 'log.txt'), written.log);
            fs.writeFileSync(path.join(out, 'frames.txt'), written.frames);
            fs.writeFileSync(path.join(out, 'done.txt'), 'done');
            running = false;
            return 4242;
        },
        alive: () => running,
        kill: () => {
            running = false;
        },
        running: () => others,
        sleep: () => Promise.resolve(),
        now: () => 0,
        files: nodeRunFiles,
    };
    const rom = path.join(root, 'fzero.z64');
    fs.writeFileSync(rom, 'rom');
    return { host, seen, rom };
}

const pass = (host: BizhawkHost, rom: string) =>
    runM64Pass({
        host,
        movie: MOVIE,
        rom,
        bizhawkVersion: '2.9.1',
        log: () => {},
        timeoutMs: 60_000,
    });

/* F-Zero X (U)'s CRC1 */
const CRC = Buffer.from('b30ed978', 'hex');

/** A one-player power-on `.m64` holding Start then A. */
function m64File(): Buffer {
    const buf = Buffer.alloc(0x400 + 2 * 4);
    buf.write('M64\x1a', 0, 'latin1');
    buf.writeUInt32LE(3, 0x4);
    buf.writeUInt32LE(100, 0xc);
    buf.writeUInt32LE(2, 0x18);
    buf.writeUInt16LE(2, 0x1c);
    buf.writeUInt32LE(1, 0x20);
    buf.write('F-ZERO X', 0xc4, 'latin1');
    CRC.copy(buf, 0xe4);
    buf.writeUInt16LE(0x45, 0xe8);
    buf.writeUInt16LE(0x0010, 0x400); /* Start */
    buf.writeUInt16LE(0x0080, 0x404); /* A */
    return buf;
}

/** The ROM that movie was made on: big-endian, CRC1 at 0x10, country at 0x3E. */
function romFile(): Buffer {
    const z64 = Buffer.alloc(0x40);
    z64.writeUInt32BE(0x80371240, 0);
    CRC.copy(z64, 0x10);
    z64[0x3e] = 0x45;
    return z64;
}

describe('drive m64 <movie> <rom> --out', () => {
    function convert(frames: string, flags: Record<string, string> = {}) {
        const { host } = fakeHost({ log: 'system N64 frame 0\nend 2 samples 2\n', frames });
        const movie = path.join(root, 'fzero.m64');
        fs.writeFileSync(movie, m64File());
        const rom = path.join(root, 'fzero.z64');
        fs.writeFileSync(rom, romFile());
        const out = path.join(root, 'fzero.bk2');
        vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
        vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
        const run = convertM64(movie, rom, new Map([['out', out], ...Object.entries(flags)]), host);
        return { run, out, rom };
    }

    it('writes the .bk2 for the ROM it was given, with the BizHawk that ran the pass', async () => {
        const { run, out, rom } = convert('0 0\n0 1\n1 1\n');
        await expect(run).resolves.toBe(0);
        const bk2 = readBk2(fs.readFileSync(out));
        expect(bk2.header.get('SHA1')).toBe(sha1(fs.readFileSync(rom)).toUpperCase());
        expect(bk2.header.get('emuVersion')).toBe('Version 2.9.1');
        expect(bk2.frames.map(f => [...f.pad.buttons])).toEqual([['Start'], ['Start'], ['A']]);
        expect(fs.readFileSync(out).includes('converted from fzero.m64')).toBe(true);
    });

    it("doesn't write a .bk2 whose frames can't give every read its sample, unless allowed", async () => {
        /* one frame reads Start, then A: the .bk2 can give it only Start */
        const refused = convert('0 2\n');
        await expect(refused.run).rejects.toThrow(
            /first at frame 0.*kept as .*fzero\.inexact\.bk2/,
        );
        expect(fs.existsSync(refused.out)).toBe(false);
        /* the refused pass's result is kept beside --out: accepting it needs no second pass */
        const kept = readBk2(fs.readFileSync(inexactPath(refused.out)));
        expect(kept.frames.map(f => [...f.pad.buttons])).toEqual([['Start']]);
        const allowed = convert('0 2\n', { inexact: 'allow' });
        /* an earlier refused pass for the same --out (each convert has its own folder) */
        fs.writeFileSync(inexactPath(allowed.out), 'stale');
        await expect(allowed.run).resolves.toBe(0);
        expect(fs.existsSync(allowed.out)).toBe(true);
        /* the written .bk2 supersedes the kept one, so no stale copy is left beside it */
        expect(fs.existsSync(inexactPath(allowed.out))).toBe(false);
        /* renaming the kept file gives what --inexact allow writes */
        expect(fs.readFileSync(inexactPath(refused.out)).equals(fs.readFileSync(allowed.out))).toBe(
            true,
        );
    });

    it.each([
        ['/movies/run.bk2', '/movies/run.inexact.bk2'],
        ['/movies/run', '/movies/run.inexact.bk2'],
        ['/movies/v1.2/run.bk2', '/movies/v1.2/run.inexact.bk2'],
    ])('keeps a refused pass for --out %s as %s', (out, kept) => {
        expect(inexactPath(out)).toBe(kept);
    });

    it('refuses an --inexact other than allow', async () => {
        await expect(convert('0 1\n1 1\n', { inexact: 'yes' }).run).rejects.toThrow(
            '--inexact takes "allow"',
        );
    });
});

describe('drive m64', () => {
    it('runs the pass on a copy of the ROM and reads the frames it played', async () => {
        const { host, seen, rom } = fakeHost({
            log: 'system N64 frame 0\nsamples 3\nend 4 samples 3\n',
            frames: '0 0\n0 1\n1 R\n2 1\n',
        });
        const { frames, report } = await pass(host, rom);
        expect(frames).toEqual([
            { sample: 0, polls: 0 },
            { sample: 0, polls: 1 },
            { sample: 1, polls: 'reset' },
            { sample: 2, polls: 1 },
        ]);
        expect(report.samplesPlayed).toBe(3);
        expect(seen.samples).toBe('16 0 0\nR\n0 5 0\n');
        expect(seen.args.at(-1)).toMatch(/^W:.*rom\.z64$/);
        /* the ROM copy and the samples are gone after the run */
        const runDir = path.dirname(seen.args.at(-1)?.slice(2) ?? '');
        expect(fs.existsSync(path.join(runDir, 'rom.z64'))).toBe(false);
        expect(fs.existsSync(path.join(runDir, 'samples.txt'))).toBe(false);
        expect(fs.existsSync(path.join(runDir, 'frames.txt'))).toBe(true);
    });

    /* 2026-12-07: reads of the run folder over WSL's 9P mount of C: fail with EIO under load */
    it.each(['log.txt', 'frames.txt'])(
        "retries a transient EIO reading the pass's %s",
        async name => {
            const { host, rom } = fakeHost({
                log: 'system N64 frame 0\nsamples 3\nend 4 samples 3\n',
                frames: '0 0\n0 1\n1 R\n2 1\n',
            });
            let failures = 2;
            const flaky: BizhawkHost = {
                ...host,
                files: {
                    ...nodeRunFiles,
                    read: f => {
                        if (f.endsWith(name) && failures-- > 0)
                            throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
                        return nodeRunFiles.read(f);
                    },
                },
            };
            const { report } = await pass(flaky, rom);
            expect(report.samplesPlayed).toBe(3);
            expect(failures).toBe(-1);
        },
    );

    it('keeps why a failed pass stopped, and names a BizHawk it could not stop', async () => {
        const { host, rom } = fakeHost({ log: '', frames: '' });
        let clock = 0;
        const stuck: BizhawkHost = {
            ...host,
            start: () => 4242,
            alive: () => true,
            kill: () => {
                throw new Error('UtilAcceptVsock: accept4 failed 110');
            },
            sleep: () => {
                clock += 60_000;
                return Promise.resolve();
            },
            now: () => clock,
        };
        await expect(pass(stuck, rom)).rejects.toThrow(
            /^BizHawk ran past 60000 ms; stopped it; couldn't stop BizHawk \(Windows PID 4242;.*UtilAcceptVsock/,
        );
    });

    /* 2026-12-07: a lost interop call ended a run while BizHawk played on; stopping it then lost the pass */
    it('leaves BizHawk running when Windows cannot be asked about it, naming its PID and folder', async () => {
        const { host, rom } = fakeHost({ log: '', frames: '' });
        const kills: number[] = [];
        const lost: BizhawkHost = {
            ...host,
            start: () => 4242,
            alive: () => {
                throw new Error('UtilAcceptVsock: accept4 failed 110');
            },
            kill: pid => kills.push(pid),
        };
        /* the folder is named by the time of day, not by the host's clock (monotonic, at 0 here) */
        const wall = vi.spyOn(Date, 'now').mockReturnValue(1_765_000_000_000);
        try {
            await expect(pass(lost, rom)).rejects.toThrow(
                /couldn't ask Windows whether BizHawk is running: UtilAcceptVsock.*\n.*Windows PID 4242\) writes to W:.*runs\/m64-1765000000000 and was left running: to stop it, Stop-Process -Id 4242/,
            );
        } finally {
            wall.mockRestore();
        }
        expect(kills).toEqual([]);
    });

    it('refuses to start beside a running EmuHawk', async () => {
        const { host, seen, rom } = fakeHost({ log: '', frames: '' }, [77]);
        await expect(pass(host, rom)).rejects.toThrow(
            /EmuHawk is already running \(Windows PID 77\)/,
        );
        expect(seen.args).toEqual([]);
    });

    it('gives the pass three frames a VI, and a thousand more, before it stops', async () => {
        const { host, seen, rom } = fakeHost({
            log: 'system N64 frame 0\nend 4 samples 3\n',
            frames: '0 1\n1 R\n2 1\n',
        });
        await pass(host, rom);
        /* MOVIE lasts 100 VIs */
        expect(seen.lua).toContain('emu.framecount() < 1300 do');
    });

    /* the script's rules that checkPass mirrors: a drift between the two desyncs the .bk2 */
    it.each([
        [
            'reads stop at a reset and at the end',
            'if i > #samples or samples[i] == "R" then break end',
        ],
        [
            'a reset waits on frames that read nothing',
            'if polls == 0 then\n    out:write(i - 1, " 0\\n")',
        ],
        [
            'the reading frame replays as the power cycle',
            'memorysavestate.loadcorestate(state)\n    joypad.set({ ["Power"] = true })',
        ],
        ['a sample sets its buttons bit by bit', 'math.floor(s[1] / 2 ^ bit) % 2 == 1'],
        ['a ROM that never loads is an error', 'note("error no ROM loaded after 120 s")'],
    ])('writes the rule: %s', (_, rule) => {
        expect(pollLua('C:\\out', 1300)).toContain(rule);
    });

    it("stops on the script's own error", async () => {
        const { host, rom } = fakeHost({
            log: 'system N64 frame 7\nerror the script started at frame 7, not 0\n',
            frames: '',
        });
        await expect(pass(host, rom)).rejects.toThrow(
            "the pass's script failed: the script started at frame 7, not 0",
        );
    });

    it('refuses a pass that stopped before the last sample', async () => {
        const { host, rom } = fakeHost({
            log: 'system N64 frame 0\nend 2 samples 1\n',
            frames: '0 0\n0 1\n',
        });
        await expect(pass(host, rom)).rejects.toThrow('read 1 of 3 samples in 2 frames');
    });

    it('says how faithful the .bk2 is', () => {
        expect(
            describeReport(
                { frames: 10, multiPollFrames: 0, inexactFrames: [], samplesPlayed: 9 },
                12,
            ),
        ).toEqual(["10 frames for the movie's 12 VIs, every sample read in order"]);
        expect(
            describeReport(
                { frames: 10, multiPollFrames: 3, inexactFrames: [4, 8], samplesPlayed: 9 },
                12,
            )[1],
        ).toBe(
            "3 frames read the pad more than once; 2 of them were meant to see two different samples (first at frame 4, 8): the .bk2 can't, so it may desync there",
        );
    });

    it('needs --out', async () => {
        await expect(runDrive(['m64', 'a.m64', 'rom.z64'])).rejects.toThrow('needs --out');
    });

    it('needs a movie and a ROM', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        await expect(runDrive(['m64', 'a.m64', '--out', 'a.bk2'])).resolves.toBe(1);
    });

    it('refuses to replay a power cycle in RetroArch', async () => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'm64-'));
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const bk2 = path.join(root, 'movie.bk2');
        fs.writeFileSync(
            bk2,
            m64ToBk2({
                movie: MOVIE,
                frames: [
                    { sample: 0, polls: 1 },
                    { sample: 1, polls: 'reset' },
                    { sample: 2, polls: 1 },
                ],
                bizhawkVersion: '2.9.1',
                romSha1: sha1(fs.readFileSync(rom)),
                gameName: 'F-ZERO X',
                source: 'm.m64',
            }),
        );
        await expect(
            runDrive([
                'tas',
                bk2,
                rom,
                '2',
                '--retroarch',
                'ra',
                '--core',
                'parallel_n64_libretro.so',
            ]),
        ).rejects.toThrow('cycles the power on 1 frames');
    });

    it("refuses to replay another player's input in RetroArch", async () => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'm64-'));
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const key = inputLog([], []).split('\r\n')[1] ?? '';
        const twoPads = key + key.replace(/^LogKey:#Reset\|Power\|/, '').replaceAll('P1 ', 'P2 ');
        const idle = '    0,    0,..................|';
        const bk2 = path.join(root, 'movie.bk2');
        fs.writeFileSync(
            bk2,
            storedZip([
                [
                    'Header.txt',
                    Buffer.from(
                        bk2Header({
                            movie: MOVIE,
                            bizhawkVersion: '2.9.1',
                            romSha1: sha1(fs.readFileSync(rom)),
                            gameName: 'F-ZERO X',
                        }),
                    ),
                ],
                [
                    'Input Log.txt',
                    Buffer.from(
                        [
                            '[Input]',
                            twoPads,
                            `|..|${idle}    0,    0,........S.........|`,
                            '[/Input]',
                        ].join('\r\n'),
                    ),
                ],
            ]),
        );
        await expect(
            runDrive([
                'tas',
                bk2,
                rom,
                '1',
                '--retroarch',
                'ra',
                '--core',
                'parallel_n64_libretro.so',
            ]),
        ).rejects.toThrow('other controllers on 1 frames');
    });
});
