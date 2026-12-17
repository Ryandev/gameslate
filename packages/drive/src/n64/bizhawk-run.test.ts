import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    type BizhawkHost,
    fileSnapshot,
    nodeRunFiles,
    passedFrame0,
    runBizhawkTas,
    snapshotFrames,
} from './bizhawk-run.js';
import { HEARTBEAT_PREFIX, snapshotLua } from './bizhawk.js';
import { collectBizhawkRun } from './bizhawk-collect.js';
import { writeRunRecord } from '../common/run-files.js';
import { isPoked, writePokes } from './poke.js';

/* reads the run folder as it is, with no waits */
const directReader = { files: nodeRunFiles, sleep: () => Promise.resolve() };

/* RDRAM with libultra's video globals (as n64-video.test.ts lays them out) and a magenta pixel */
function rdramWithScreen(): Buffer {
    const ram = Buffer.alloc(0x800000);
    const put = (g: number, v: number) => ram.writeUInt32BE(v >>> 0, g & 0x1fffffff);
    const [ctxA, ctxB, viCurr, mode, fb] = [
        0x800eb3d0, 0x800eb400, 0x800eb430, 0x800e0000, 0x80300000,
    ];
    put(viCurr, ctxB);
    put(viCurr + 4, ctxA);
    for (const ctx of [ctxA, ctxB]) {
        put(ctx + 4, fb);
        put(ctx + 8, mode);
    }
    put(mode + 4, 2);
    put(mode + 8, 320);
    ram.writeUInt16BE(0b11111_00000_11111_1, fb & 0x1fffffff);
    put(0x80000308, 0xb0000000);
    return ram;
}

function rdramAtBoot(): Buffer {
    const ram = Buffer.alloc(0x800000);
    ram.writeUInt32BE(0xb0000000, 0x308);
    return ram;
}

let root = '';
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** A Windows that installs a fake BizHawk and, when it "runs", writes what the Lua would. */
function fakeHost(opts: {
    finish: boolean;
    frames: number[];
    /** frames dumped before boot sets up video: only osRomBase, no video context */
    bootFrames?: number[];
    /** frames dumped just after a console reset: all zeros */
    resetFrames?: number[];
    started?: boolean;
    logLines?: string[];
    /** EmuHawks already running before the run */
    others?: number[];
}) {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'bizhawk-'));
    const calls: string[] = [];
    let clock = 0;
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
        install: (url, dir) => {
            calls.push(`install ${url}`);
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'EmuHawk.exe'), 'MZ');
        },
        start: (exe, args) => {
            calls.push(`start ${exe} ${args.join(' ')}`);
            running = true;
            const lua = args.find(a => a.startsWith('--lua='))?.slice('--lua=W:'.length) ?? '';
            const out = path.dirname(lua);
            for (const f of opts.frames)
                fs.writeFileSync(
                    path.join(out, `${f}.rdram`),
                    opts.resetFrames?.includes(f)
                        ? Buffer.alloc(0x800000)
                        : opts.bootFrames?.includes(f)
                          ? rdramAtBoot()
                          : rdramWithScreen(),
                );
            if (opts.started ?? true) {
                const lines = [
                    'system N64 movie PLAY',
                    ...(opts.logLines ?? []),
                    ...opts.frames.map(f => `snapshot ${f}`),
                ];
                fs.writeFileSync(path.join(out, 'log.txt'), `${lines.join('\n')}\n`);
            }
            if (opts.finish) fs.writeFileSync(path.join(out, 'done.txt'), 'done');
            return 4242;
        },
        alive: () => running,
        kill: pid => {
            calls.push(`kill ${pid}`);
            running = false;
        },
        running: () => opts.others ?? [],
        sleep: () => {
            clock += 1000;
            return Promise.resolve();
        },
        now: () => clock,
        files: nodeRunFiles,
    };
    return { host, calls };
}

const header = new Map([
    ['emuVersion', 'Version 1.8.1'],
    ['Core', 'Mupen64Plus'],
]);

/* a run files a snapshot per frame, writing and reading 8 MB of RDRAM and drawing its screen:
 * about 100 ms a test here, past vitest's 5 s in a loaded full check (2026-12-16, 17). The run's
 * own clock is the fake host's; this is room, not a budget (testing.md, "Time under load") */
const ROOM = { timeout: 30_000 };

describe('drive tas --emulator bizhawk', ROOM, () => {
    it('files a boot frame with no video context yet, without a screen drawn from RDRAM', async () => {
        /* Mario Party's TAS (6114S): a watch fired at frame 23, and the whole run failed there */
        const { host } = fakeHost({ finish: true, frames: [23, 1640], bootFrames: [23] });
        const movie = path.join(root, 'mp.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const snaps = await runBizhawkTas({
            host,
            header,
            moviePath: movie,
            rom,
            frames: [23, 1640],
            snapshotDir: path.join(root, 'snapshots'),
            log: () => undefined,
            timeoutMs: 60_000,
        });
        expect(fs.existsSync(path.join(snaps.get(23) ?? '', 'rdram.bin'))).toBe(true);
        expect(fs.existsSync(path.join(snaps.get(23) ?? '', 'screen.png'))).toBe(false);
        expect(fs.existsSync(path.join(snaps.get(1640) ?? '', 'screen.png'))).toBe(true);
    });

    it('runs the movie, files a snapshot per frame and closes BizHawk', async () => {
        const { host, calls } = fakeHost({ finish: true, frames: [1640, 3000] });
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, "Yoshi's Story (U) [!].z64");
        fs.writeFileSync(rom, 'rom');
        const snaps = await runBizhawkTas({
            host,
            header,
            moviePath: movie,
            rom,
            frames: [1640, 3000],
            snapshotDir: path.join(root, 'snapshots'),
            log: () => undefined,
            timeoutMs: 60_000,
        });
        expect([...snaps.keys()]).toEqual([1640, 3000]);
        const one = snaps.get(1640) ?? '';
        expect(fs.readFileSync(path.join(one, 'rdram.bin')).length).toBe(0x800000);
        expect(fs.existsSync(path.join(one, 'screen.png'))).toBe(true);
        expect(calls.find(c => c.startsWith('start'))).toMatch(
            /BizHawk-2\.2\.1.*--movie=W:.*movie\.bk2 --lua=W:.*\.lua W:.*\/rom\.z64$/,
        );
        expect(calls).toContain('kill 4242');
        /* the run's copies of the movie and ROM are gone */
        const runs = path.join(root, 'GameSlate', 'runs');
        const run = path.join(runs, fs.readdirSync(runs)[0] ?? '');
        expect(fs.readdirSync(run).filter(f => /movie|rom/.test(f))).toEqual([]);
    });

    /* 2026-12-01: snapshots.lua calls client.exit() right after writing done.txt, so BizHawk can
     * exit between alive(pid) and Stop-Process; a Stop-Process error in finally must not drop the
     * finished snapshots or leave movie.bk2 / rom behind */
    it('still deletes temp inputs and files snapshots when kill fails after done.txt', async () => {
        const { host } = fakeHost({ finish: true, frames: [1640] });
        const failingHost: BizhawkHost = {
            ...host,
            kill: () => {
                throw new Error('Stop-Process exited with 1');
            },
        };
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const snaps = await runBizhawkTas({
            host: failingHost,
            header,
            moviePath: movie,
            rom,
            frames: [1640],
            snapshotDir: path.join(root, 'snapshots'),
            log: () => undefined,
            timeoutMs: 60_000,
        });
        expect([...snaps.keys()]).toEqual([1640]);
        const runs = path.join(root, 'GameSlate', 'runs');
        const run = path.join(runs, fs.readdirSync(runs)[0] ?? '');
        expect(fs.readdirSync(run).filter(f => /movie|rom/.test(f))).toEqual([]);
    });

    /* 2026-12-05: two hung EmuHawks from earlier runs kept WSL interop timing out */
    it('refuses to start beside a running EmuHawk, naming it and leaving it alone', async () => {
        const { host, calls } = fakeHost({ finish: true, frames: [1640], others: [9001, 9002] });
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        await expect(
            runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom,
                frames: [1640],
                snapshotDir: path.join(root, 'snapshots'),
                log: () => undefined,
                timeoutMs: 60_000,
            }),
        ).rejects.toThrow(/EmuHawk is already running \(Windows PID 9001, 9002\)/);
        expect(calls.filter(c => /^(start|kill|install)/.test(c))).toEqual([]);
    });

    /* review: interop down fails Stop-Process and every later check; the run's own reason, the PID
     * and the snapshots it took must all survive */
    it('names a BizHawk a failed run could not stop, keeping why it stopped and what it took', async () => {
        const { host } = fakeHost({ finish: false, frames: [1640] });
        let interopDown = false;
        const stuckHost: BizhawkHost = {
            ...host,
            alive: pid => {
                if (interopDown) throw new Error('UtilAcceptVsock: accept4 failed 110');
                return host.alive(pid);
            },
            kill: () => {
                interopDown = true;
                throw new Error('UtilAcceptVsock: accept4 failed 110');
            },
        };
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        await expect(
            runBizhawkTas({
                host: stuckHost,
                header,
                moviePath: movie,
                rom,
                frames: [1640],
                snapshotDir: path.join(root, 'snapshots'),
                log: () => undefined,
                timeoutMs: 5000,
            }),
        ).rejects.toThrow(
            /^BizHawk ran past 5000 ms; stopped it; couldn't stop BizHawk \(Windows PID 4242; .*Stop-Process -Id 4242\): UtilAcceptVsock.* \(kept the 1 snapshots taken, to frame 1640; --resume 1640/,
        );
        expect(fs.readdirSync(path.join(root, 'snapshots'))).toContain('001640');
        const runs = path.join(root, 'GameSlate', 'runs');
        const run = path.join(runs, fs.readdirSync(runs)[0] ?? '');
        expect(fs.readdirSync(run).filter(f => /movie|rom/.test(f))).toEqual([]);
    });

    it('stops BizHawk and fails loud when the run never finishes', async () => {
        const { host, calls } = fakeHost({ finish: false, frames: [] });
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        await expect(
            runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom,
                frames: [1640],
                snapshotDir: path.join(root, 'snapshots'),
                log: () => undefined,
                timeoutMs: 5000,
            }),
        ).rejects.toThrow(/ran past 5000 ms/);
        expect(calls).toContain('kill 4242');
    });

    /* 2026-12-04: a Bomberman Hero replay closed at frame 242500 of 307110 filed none of its 97 snapshots */
    it('keeps the snapshots a run took before it stopped, so a rerun resumes from them', async () => {
        const { host, calls } = fakeHost({ finish: false, frames: [2500, 5000] });
        const movie = path.join(root, 'bh.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const snapshotDir = path.join(root, 'snapshots');
        await expect(
            runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom,
                frames: [2500, 5000, 7500],
                snapshotDir,
                log: () => undefined,
                timeoutMs: 5000,
            }),
        ).rejects.toThrow(
            /ran past 5000 ms; stopped it \(kept the 2 snapshots taken, to frame 5000; --resume 5000 carries on from there\)/,
        );
        expect(calls).toContain('kill 4242');
        expect(fs.readdirSync(snapshotDir).sort()).toEqual(['002500', '005000', 'bizhawk-log.txt']);
        expect(fs.existsSync(path.join(snapshotDir, '005000', 'rdram.bin'))).toBe(true);
        expect(fs.readFileSync(path.join(snapshotDir, 'bizhawk-log.txt'), 'utf8')).toMatch(
            /snapshot 5000/,
        );
    });

    it('marks the post-poke snapshots a stopped poked run kept', async () => {
        const { host } = fakeHost({ finish: false, frames: [1300, 1330] });
        const movie = path.join(root, 'cv.bk2');
        fs.writeFileSync(movie, 'bk2');
        const snapshotDir = path.join(root, 'snapshots-poke');
        const pokes = [
            { frame: 1300, type: 'u32' as const, address: 0x801cab40, value: 1234, hold: false },
        ];
        writePokes(snapshotDir, pokes);
        await expect(
            runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom: movie,
                frames: [1300, 1330, 1420],
                snapshotDir,
                pokes,
                log: () => undefined,
                timeoutMs: 5000,
            }),
        ).rejects.toThrow(/kept the 2 snapshots taken/);
        expect(isPoked(path.join(snapshotDir, '001300'))).toBe(false);
        expect(isPoked(path.join(snapshotDir, '001330'))).toBe(true);
    });

    /* 2026-12-04: a Space Station Silicon Valley rerun, believed to resume from frame 62500,
     * replayed the movie from its start: nothing loaded the kept state */
    it('resumes from a kept snapshot: the script loads its state', async () => {
        const { host, calls } = fakeHost({ finish: true, frames: [7500] });
        const movie = path.join(root, 'sssv.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const snapshotDir = path.join(root, 'snapshots');
        fs.mkdirSync(path.join(snapshotDir, '005000'), { recursive: true });
        fs.writeFileSync(path.join(snapshotDir, '005000', 'bizhawk.state'), 'state at 5000');
        fs.writeFileSync(path.join(snapshotDir, 'bizhawk-log.txt'), 'the full run');
        fs.mkdirSync(path.join(snapshotDir, '007500'));
        fs.writeFileSync(path.join(snapshotDir, '007500', 'rdram.bin'), 'the full run');
        let script = '';
        let stateThen = '';
        const start = host.start;
        host.start = (exe, args, cwd) => {
            const lua = args.find(a => a.startsWith('--lua=W:'))?.slice('--lua=W:'.length) ?? '';
            script = fs.readFileSync(lua, 'utf8');
            stateThen = fs.readFileSync(path.join(path.dirname(lua), 'resume.state'), 'utf8');
            return start(exe, args, cwd);
        };
        const snaps = await runBizhawkTas({
            host,
            header,
            moviePath: movie,
            rom,
            frames: [7500],
            snapshotDir,
            resumeFrom: 5000,
            log: () => undefined,
            timeoutMs: 60_000,
        });
        expect(stateThen).toBe('state at 5000');
        expect(script).toMatch(/savestate\.load\("W:.*\/resume\.state"\)/);
        expect([...snaps.keys()]).toEqual([7500]);
        expect(fs.readFileSync(path.join(snapshotDir, '007500', 'rdram.bin'), 'utf8')).not.toBe(
            'the full run',
        );
        expect(fs.readFileSync(path.join(snapshotDir, 'bizhawk-log.txt'), 'utf8')).toBe(
            'the full run',
        );
        expect(
            fs.readFileSync(path.join(snapshotDir, 'bizhawk-log-from-005000.txt'), 'utf8'),
        ).toMatch(/snapshot 7500/);
        expect(calls).toContain('kill 4242');
        const run = path.join(root, 'GameSlate', 'runs');
        expect(fs.readdirSync(path.join(run, fs.readdirSync(run)[0] ?? ''))).not.toContain(
            'resume.state',
        );
    });

    it("pokes from the script, resumed from the game's own snapshot, and marks what came after", async () => {
        const { host } = fakeHost({ finish: true, frames: [1300, 1330] });
        const movie = path.join(root, 'cv.bk2');
        fs.writeFileSync(movie, 'bk2');
        const own = path.join(root, 'snapshots');
        fs.mkdirSync(path.join(own, '001275'), { recursive: true });
        fs.writeFileSync(path.join(own, '001275', 'bizhawk.state'), 'state at 1275');
        const snapshotDir = path.join(root, 'snapshots-poke');
        const pokes = [
            { frame: 1300, type: 'u32' as const, address: 0x801cab40, value: 1234, hold: false },
        ];
        writePokes(snapshotDir, pokes);
        let script = '';
        const start = host.start;
        host.start = (exe, args, cwd) => {
            const lua = args.find(a => a.startsWith('--lua=W:'))?.slice('--lua=W:'.length) ?? '';
            script = fs.readFileSync(lua, 'utf8');
            return start(exe, args, cwd);
        };
        const snaps = await runBizhawkTas({
            host,
            header,
            moviePath: movie,
            rom: movie,
            frames: [1300, 1330],
            snapshotDir,
            resumeFrom: 1275,
            resumeDir: own,
            pokes,
            log: () => undefined,
            timeoutMs: 60_000,
        });
        expect(script).toContain('memory.write_u32_be(0x1cab40, 1234)');
        expect(isPoked(snaps.get(1300) ?? '')).toBe(false);
        expect(isPoked(snaps.get(1330) ?? '')).toBe(true);
        expect(fs.readdirSync(own)).toEqual(['001275']);
    });

    it.each([
        ['with no kept state', [7500], false, /no kept snapshot of frame 5000 to resume from/],
        [
            'to a frame at or before the kept one',
            [2500, 5000, 7500],
            true,
            /can't reach frame 2500, 5000/,
        ],
    ])('refuses to resume %s, before fetching BizHawk', async (_, frames, keep, message) => {
        const { host, calls } = fakeHost({ finish: true, frames: [] });
        const movie = path.join(root, 'sssv.bk2');
        fs.writeFileSync(movie, 'bk2');
        const snapshotDir = path.join(root, 'snapshots');
        if (keep) {
            fs.mkdirSync(path.join(snapshotDir, '005000'), { recursive: true });
            fs.writeFileSync(path.join(snapshotDir, '005000', 'bizhawk.state'), 'state at 5000');
        }
        await expect(
            runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom: movie,
                frames,
                snapshotDir,
                resumeFrom: 5000,
                log: () => undefined,
                timeoutMs: 60_000,
            }),
        ).rejects.toThrow(message);
        expect(calls).toEqual([]);
        expect(fs.existsSync(path.join(root, 'GameSlate', 'runs'))).toBe(false);
    });

    it('fails loud when the script could not resume on the kept frame', async () => {
        const { host } = fakeHost({
            finish: true,
            frames: [],
            logLines: ['error resuming at frame 5000: on frame 0, movie INACTIVE nil'],
        });
        const movie = path.join(root, 'sssv.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const snapshotDir = path.join(root, 'snapshots');
        fs.mkdirSync(path.join(snapshotDir, '005000'), { recursive: true });
        fs.writeFileSync(path.join(snapshotDir, '005000', 'bizhawk.state'), 'state at 5000');
        await expect(
            runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom,
                frames: [7500],
                snapshotDir,
                resumeFrom: 5000,
                log: () => undefined,
                timeoutMs: 60_000,
            }),
        ).rejects.toThrow(/script failed: resuming at frame 5000/);
    });

    /* 2026-12-05: a Rocket replay's BizHawk quit at once and the error named a log.txt that was never written */
    it('says the script wrote no log when BizHawk quits without one', async () => {
        const { host } = fakeHost({ finish: false, frames: [], started: false });
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const run = runBizhawkTas({
            host: { ...host, alive: () => false },
            header,
            moviePath: movie,
            rom,
            frames: [1640],
            snapshotDir: path.join(root, 'snapshots'),
            log: () => undefined,
            timeoutMs: 60 * 60 * 1000,
        });
        await expect(run).rejects.toThrow(/exited and the script wrote no log in /);
        await expect(run).rejects.not.toThrow(/log\.txt/);
    });

    /* 2026-12-08: a Castlevania poke run wrote done.txt and exited between the done check and the
     * exit check, and a finished run was reported as an early exit */
    it('files a run that writes done.txt and exits between the done and exit checks', async () => {
        const { host } = fakeHost({ finish: false, frames: [1640] });
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const snaps = await runBizhawkTas({
            host: {
                ...host,
                /* asked only after the done check found nothing: the script finishes, then exits */
                alive: () => {
                    const runs = path.join(root, 'GameSlate', 'runs');
                    const dir = path.join(runs, fs.readdirSync(runs)[0] ?? '');
                    fs.writeFileSync(path.join(dir, 'done.txt'), 'done');
                    return false;
                },
            },
            header,
            moviePath: movie,
            rom,
            frames: [1640],
            snapshotDir: path.join(root, 'snapshots'),
            log: () => undefined,
            timeoutMs: 60 * 60 * 1000,
        });
        expect([...snaps.keys()]).toEqual([1640]);
    });

    it('names the log when BizHawk exits after starting the script', async () => {
        const { host } = fakeHost({ finish: false, frames: [] });
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        await expect(
            runBizhawkTas({
                host: { ...host, alive: () => false },
                header,
                moviePath: movie,
                rom,
                frames: [1640],
                snapshotDir: path.join(root, 'snapshots'),
                log: () => undefined,
                timeoutMs: 60 * 60 * 1000,
            }),
        ).rejects.toThrow(/exited early; its log: .*log\.txt/);
    });

    it('stops BizHawk when the script never starts: a dialog nobody will click', async () => {
        const { host, calls } = fakeHost({ finish: false, frames: [], started: false });
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        await expect(
            runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom,
                frames: [1640],
                snapshotDir: path.join(root, 'snapshots'),
                log: () => undefined,
                timeoutMs: 60 * 60 * 1000,
            }),
        ).rejects.toThrow(/never started the script/);
        expect(calls).toContain('kill 4242');
    });

    /* 2026-12-03: Windows keeps a stopped BizHawk's files locked until it exits; deleting the ROM
     * copy straight after Stop-Process threw EACCES, which replaced "never started the script" */
    it('deletes the inputs only once a stopped BizHawk has exited, keeping the reason it stopped', async () => {
        const { host } = fakeHost({ finish: false, frames: [], started: false });
        let killed = false;
        let exitingPolls = 3;
        let deletedWhileAlive = false;
        const runs = path.join(root, 'GameSlate', 'runs');
        const romCopies = () =>
            fs
                .readdirSync(runs)
                .flatMap(r => fs.readdirSync(path.join(runs, r)).filter(f => f.startsWith('rom')));
        const lockingHost: BizhawkHost = {
            ...host,
            kill: () => {
                killed = true;
            },
            alive: () => {
                if (!killed) return true;
                if (exitingPolls === 0) return false;
                exitingPolls--;
                if (romCopies().length === 0) deletedWhileAlive = true;
                return true;
            },
        };
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        await expect(
            runBizhawkTas({
                host: lockingHost,
                header,
                moviePath: movie,
                rom,
                frames: [1640],
                snapshotDir: path.join(root, 'snapshots'),
                log: () => undefined,
                timeoutMs: 60 * 60 * 1000,
            }),
        ).rejects.toThrow(/never started the script/);
        expect(deletedWhileAlive).toBe(false);
        expect(exitingPolls).toBe(0);
        expect(romCopies()).toEqual([]);
    });

    it('stops BizHawk when the emulation stops advancing: no new log line for 10 minutes', async () => {
        const { host, calls } = fakeHost({ finish: false, frames: [] });
        const movie = path.join(root, 'ss.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        await expect(
            runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom,
                frames: [1640],
                snapshotDir: path.join(root, 'snapshots'),
                log: () => undefined,
                timeoutMs: 2 * 60 * 60 * 1000,
            }),
        ).rejects.toThrow(
            /stopped advancing \(its log ends "system N64 movie PLAY"\); stopped it\. It never passed frame 0/,
        );
        expect(calls).toContain('kill 4242');
    });

    it.each([
        [['frame 0'], true],
        [['frame 0', 'watch 0 1'], true],
        [['frame 0', 'frame 300'], false],
        [['frame 0', 'frame 3000'], false],
    ])(
        'names the interpreter only when a stalled log %j never passed frame 0',
        async (logLines, hinted) => {
            const { host } = fakeHost({ finish: false, frames: [], logLines });
            const movie = path.join(root, 'ss.bk2');
            fs.writeFileSync(movie, 'bk2');
            const rom = path.join(root, 'rom.z64');
            fs.writeFileSync(rom, 'rom');
            const run = runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom,
                frames: [1640],
                snapshotDir: path.join(root, 'snapshots'),
                log: () => undefined,
                timeoutMs: 2 * 60 * 60 * 1000,
            });
            if (hinted)
                await expect(run).rejects.toThrow(/never passed frame 0: .*try --cpu interpreter/);
            else
                await expect(run).rejects.toThrow(
                    /stopped advancing \(its log ends "[^"]*"\); stopped it\nBizHawk run /,
                );
        },
    );

    it('reads the heartbeat the script writes', () => {
        expect(snapshotLua('C:\\run', [100])).toContain(`note("${HEARTBEAT_PREFIX}" .. n)`);
        expect(
            passedFrame0(
                `system N64 movie PLAY\r\n${HEARTBEAT_PREFIX}0\r\n${HEARTBEAT_PREFIX}300\r\n`,
            ),
        ).toBe(true);
        expect(passedFrame0(`${HEARTBEAT_PREFIX}0\r\nwatch 0 1\r\n`)).toBe(false);
    });

    it("fails loud with the script's own error when a watched read fails", async () => {
        const { host, calls } = fakeHost({
            finish: true,
            frames: [],
            logLines: ["error attempt to call a nil value (field 'read_u8_be')"],
        });
        const movie = path.join(root, 'ss.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        await expect(
            runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom,
                frames: [],
                snapshotDir: path.join(root, 'snapshots'),
                log: () => undefined,
                timeoutMs: 60_000,
            }),
        ).rejects.toThrow(/script failed: attempt to call a nil value \(field 'read_u8_be'\)/);
        expect(calls).toContain('kill 4242');
    });

    it('refuses a dump that is not the console RAM', async () => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'bizhawk-'));
        const misread = Buffer.alloc(0x800000);
        misread.writeUInt32BE(0x12345678, 0x100);
        fs.writeFileSync(path.join(root, '100.rdram'), misread);
        await expect(
            fileSnapshot(directReader, root, 100, path.join(root, 'snaps')),
        ).rejects.toThrow(/osRomBase missing/);
        fs.writeFileSync(path.join(root, '101.rdram'), Buffer.alloc(0x7ff000));
        await expect(
            fileSnapshot(directReader, root, 101, path.join(root, 'snaps')),
        ).rejects.toThrow(/osRomBase missing/);
    });

    /* Banjo-Kazooie's 100% (3260M) resets the console: frame 21911's dump was all zeros, and the
     * whole run's 337 other snapshots were lost when filing stopped there */
    it('files a reset frame, whose RAM the emulator has cleared, without a screen', async () => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'bizhawk-'));
        fs.writeFileSync(path.join(root, '100.rdram'), Buffer.alloc(0x800000));
        const filed = await fileSnapshot(directReader, root, 100, path.join(root, 'snaps'));
        expect(filed.reset).toBe(true);
        expect(fs.existsSync(path.join(filed.dir, 'rdram.bin'))).toBe(true);
        expect(fs.existsSync(path.join(filed.dir, 'screen.png'))).toBe(false);
    });

    it('fails loud when every dump of a run is empty: the script read the wrong memory', async () => {
        const { host } = fakeHost({ finish: true, frames: [23, 1640], resetFrames: [23, 1640] });
        const movie = path.join(root, 'bk.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const run = (frames: number[]) =>
            runBizhawkTas({
                host,
                header,
                moviePath: movie,
                rom,
                frames,
                snapshotDir: path.join(root, 'snapshots'),
                log: () => undefined,
                timeoutMs: 60_000,
            });
        await expect(run([23, 1640])).rejects.toThrow(
            /every RDRAM dump of this run is empty \(2\)/,
        );
    });

    it('files a run with a reset among its frames', async () => {
        const { host } = fakeHost({ finish: true, frames: [23, 1640], resetFrames: [23] });
        const movie = path.join(root, 'bk.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        const snaps = await runBizhawkTas({
            host,
            header,
            moviePath: movie,
            rom,
            frames: [23, 1640],
            snapshotDir: path.join(root, 'snapshots'),
            log: () => undefined,
            timeoutMs: 60_000,
        });
        expect([...snaps.keys()]).toEqual([23, 1640]);
        expect(fs.existsSync(path.join(snaps.get(1640) ?? '', 'screen.png'))).toBe(true);
    });
});

describe('the frames a BizHawk run snapshotted', () => {
    it('reads them from the script log', () => {
        expect(
            snapshotFrames(
                'system N64 movie PLAY\nwatch 877 0 7\nsnapshot 877\nsnapshot 202512\nend 202512 FINISHED\n',
            ),
        ).toEqual([877, 202512]);
    });
});

/* 2026-12-07, under load on WSL: a read of the run's log.txt over /mnt/c failed with EIO, and a
 * lost interop call ended the command; both stopped a BizHawk that was playing fine */
describe('a BizHawk run on a loaded WSL host', ROOM, () => {
    const errno = (code: string) => Object.assign(new Error(`${code}: i/o error`), { code });

    /**
     * Files whose `op` of a file ending in `name` fails with `code`, `times` times (Infinity:
     * always), once `when()` holds; and how often that op was tried on it.
     */
    function flakyFiles(f: {
        op: 'size' | 'read';
        name: string;
        code: string;
        times: number;
        when?: () => boolean;
    }) {
        let left = f.times;
        const tries = { count: 0 };
        const fail = (file: string) => {
            if (!file.endsWith(f.name) || !(f.when?.() ?? true)) return;
            tries.count++;
            if (left-- > 0) throw errno(f.code);
        };
        const files = {
            ...nodeRunFiles,
            [f.op]: (file: string) => {
                fail(file);
                return f.op === 'size' ? nodeRunFiles.size(file) : nodeRunFiles.read(file);
            },
        };
        return { files, tries };
    }

    const inputs = () => {
        const movie = path.join(root, 'ys.bk2');
        fs.writeFileSync(movie, 'bk2');
        const rom = path.join(root, 'rom.z64');
        fs.writeFileSync(rom, 'rom');
        return { moviePath: movie, rom };
    };
    const theRun = () => {
        const runs = path.join(root, 'GameSlate', 'runs');
        const id = fs.readdirSync(runs)[0] ?? '';
        return { id, dir: path.join(runs, id) };
    };
    const run = (host: BizhawkHost, o: { log?: (line: string) => void; timeoutMs?: number } = {}) =>
        runBizhawkTas({
            host,
            header,
            ...inputs(),
            frames: [1640],
            snapshotDir: path.join(root, 'snapshots'),
            log: o.log ?? (() => undefined),
            timeoutMs: o.timeoutMs ?? 60_000,
        });
    const interopLost = () => {
        throw new Error('UtilAcceptVsock: accept4 failed 110');
    };

    it.each([
        ['EIO', 4],
        ['EAGAIN', 4],
    ])(
        'retries a transient %s reading the run folder, and the run goes on',
        async (code, times) => {
            const { host, calls } = fakeHost({ finish: true, frames: [1640] });
            const flaky = flakyFiles({ op: 'size', name: 'done.txt', code, times });
            const snaps = await run({ ...host, files: flaky.files });
            expect([...snaps.keys()]).toEqual([1640]);
            expect(flaky.tries.count).toBe(times + 1);
            /* stopped only by the cleanup after done.txt */
            expect(calls.filter(c => c.startsWith('kill'))).toEqual(['kill 4242']);
        },
    );

    it.each(['EIO', 'EAGAIN'])('retries a transient %s reading the finished log', async code => {
        const { host } = fakeHost({ finish: true, frames: [1640] });
        const flaky = flakyFiles({ op: 'read', name: 'log.txt', code, times: 1 });
        const snaps = await run({ ...host, files: flaky.files });
        expect([...snaps.keys()]).toEqual([1640]);
        expect(flaky.tries.count).toBe(2);
    });

    it('retries a transient EIO reading a snapshot it files', async () => {
        const { host } = fakeHost({ finish: true, frames: [1640] });
        let failures = 2;
        const files = {
            ...nodeRunFiles,
            readBytes: (f: string) => {
                if (f.endsWith('1640.rdram') && failures-- > 0) throw errno('EIO');
                return nodeRunFiles.readBytes(f);
            },
        };
        const snaps = await run({ ...host, files });
        expect(fs.existsSync(path.join(snaps.get(1640) ?? '', 'rdram.bin'))).toBe(true);
        expect(failures).toBe(-1);
    });

    it('fails at once on an error a retry cannot fix, and stops BizHawk', async () => {
        const { host, calls } = fakeHost({ finish: true, frames: [1640] });
        const flaky = flakyFiles({ op: 'size', name: 'done.txt', code: 'EACCES', times: Infinity });
        await expect(run({ ...host, files: flaky.files })).rejects.toThrow(
            /^EACCES.*\n.*; it was stopped$/,
        );
        expect(flaky.tries.count).toBe(1);
        expect(calls).toContain('kill 4242');
    });

    it('gives up after 5 transient failures, leaving BizHawk running and saying where it is', async () => {
        const { host, calls } = fakeHost({ finish: true, frames: [1640] });
        const flaky = flakyFiles({ op: 'size', name: 'done.txt', code: 'EIO', times: Infinity });
        const err = await run({ ...host, files: flaky.files }).catch((e: unknown) => e);
        expect(flaky.tries.count).toBe(5);
        const { id, dir } = theRun();
        expect(String(err)).toContain(
            `reading ${path.join(dir, 'done.txt')} failed 5 times (EIO)\nBizHawk run ${id} (Windows PID 4242) writes to W:${dir} and was left running: once done.txt is there, the same command with --collect ${id} files its snapshots; to stop it instead: Stop-Process -Id 4242`,
        );
        expect(calls.filter(c => c.startsWith('kill'))).toEqual([]);
        /* BizHawk still reads its copies of the movie and ROM */
        expect(fs.readdirSync(dir)).toEqual(expect.arrayContaining(['movie.bk2', 'rom.z64']));
    });

    it('leaves BizHawk running when Windows cannot be asked whether it runs', async () => {
        const { host, calls } = fakeHost({ finish: false, frames: [1640] });
        await expect(run({ ...host, alive: interopLost })).rejects.toThrow(
            /^couldn't ask Windows whether BizHawk is running: UtilAcceptVsock: accept4 failed 110\n.*was left running.*Stop-Process -Id 4242$/s,
        );
        expect(calls.filter(c => c.startsWith('kill'))).toEqual([]);
    });

    it('stops a stalled BizHawk even when its log cannot be read to say why', async () => {
        const { host, calls } = fakeHost({ finish: false, frames: [], logLines: ['frame 0'] });
        const flaky = flakyFiles({ op: 'read', name: 'log.txt', code: 'EIO', times: Infinity });
        const err = String(
            await run({ ...host, files: flaky.files }, { timeoutMs: 2 * 60 * 60 * 1000 }).catch(
                (e: unknown) => e,
            ),
        );
        expect(err).toMatch(/log\.txt failed 5 times \(EIO\)/);
        expect(err).not.toMatch(/left running/);
        expect(calls).toContain('kill 4242');
    });

    it('cleans up after a BizHawk that exited even when its log cannot be seen', async () => {
        const { host } = fakeHost({ finish: false, frames: [] });
        let exited = false;
        const flaky = flakyFiles({
            op: 'size',
            name: 'log.txt',
            code: 'EIO',
            times: Infinity,
            when: () => exited,
        });
        const gone: BizhawkHost = {
            ...host,
            files: flaky.files,
            alive: () => {
                exited = true;
                return false;
            },
        };
        const err = String(await run(gone).catch((e: unknown) => e));
        expect(err).toMatch(/log\.txt failed 5 times \(EIO\).*\n.*; it was stopped$/);
        expect(fs.readdirSync(theRun().dir).filter(f => /movie|rom/.test(f))).toEqual([]);
    });

    it('keeps the snapshots of a stopped run through a transient EIO reading its log', async () => {
        const { host } = fakeHost({ finish: false, frames: [1640] });
        const flaky = flakyFiles({ op: 'read', name: 'log.txt', code: 'EIO', times: 2 });
        await expect(run({ ...host, files: flaky.files }, { timeoutMs: 5000 })).rejects.toThrow(
            /ran past 5000 ms; stopped it \(kept the 1 snapshots taken, to frame 1640/,
        );
        expect(fs.existsSync(path.join(root, 'snapshots', '001640', 'rdram.bin'))).toBe(true);
    });

    it('says where the run is as BizHawk starts, before anything can end the command', async () => {
        const { host } = fakeHost({ finish: true, frames: [1640] });
        const lines: string[] = [];
        await run(host, { log: line => lines.push(line) });
        const { id, dir } = theRun();
        expect(lines).toContainEqual(
            expect.stringMatching(
                new RegExp(
                    `^BizHawk 2\\.2\\.1 running: BizHawk run ${id} \\(Windows PID 4242\\) writes to W:${dir}.*--collect ${id}.*Stop-Process -Id 4242$`,
                ),
            ),
        );
    });

    it('names the run, its folder and PID when a run it stopped fails too, without --collect', async () => {
        const { host } = fakeHost({ finish: false, frames: [] });
        const err = String(await run(host, { timeoutMs: 5000 }).catch((e: unknown) => e));
        const { id, dir } = theRun();
        expect(err).toContain(
            `ran past 5000 ms; stopped it\nBizHawk run ${id} (Windows PID 4242) writes to W:${dir}; it was stopped`,
        );
        expect(err).not.toMatch(/--collect/);
    });

    it('says BizHawk may still be running when it could not be stopped', async () => {
        const { host } = fakeHost({ finish: false, frames: [] });
        const err = String(
            await run({ ...host, kill: interopLost }, { timeoutMs: 5000 }).catch((e: unknown) => e),
        );
        expect(err).toMatch(
            /\nBizHawk run \d+ .*; it may still be running: Stop-Process -Id 4242$/,
        );
    });

    it('records what the run is for beside its outputs', async () => {
        const { host } = fakeHost({ finish: true, frames: [1640] });
        await run(host);
        expect(JSON.parse(fs.readFileSync(path.join(theRun().dir, 'run.json'), 'utf8'))).toEqual({
            snapshotDir: path.join(root, 'snapshots'),
            pid: 4242,
        });
    });
});

describe('collecting a run the command stopped watching', ROOM, () => {
    /** A run folder as BizHawk leaves it: a snapshot of frame 5500, its log, the ROM copy. */
    function madeRun(o: { resumeFrom?: number; done: boolean }) {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'bizhawk-collect-'));
        const id = '1796603917403';
        const dir = path.join(root, 'GameSlate', 'runs', id);
        fs.mkdirSync(dir, { recursive: true });
        const snapshotDir = path.join(root, 'snapshots');
        writeRunRecord(dir, { snapshotDir, resumeFrom: o.resumeFrom, pid: 4242 });
        fs.writeFileSync(path.join(dir, '5500.rdram'), rdramWithScreen());
        fs.writeFileSync(path.join(dir, 'log.txt'), 'system N64 movie PLAY\nsnapshot 5500\n');
        fs.writeFileSync(path.join(dir, 'rom.z64'), 'rom');
        fs.writeFileSync(path.join(dir, 'movie.bk2'), 'bk2');
        if (o.done) fs.writeFileSync(path.join(dir, 'done.txt'), 'done');
        const events: string[] = [];
        const romThere = () => fs.existsSync(path.join(dir, 'rom.z64'));
        let polls = 0;
        const host: BizhawkHost = {
            ...fakeHostless(),
            files: {
                ...nodeRunFiles,
                readBytes: f => {
                    events.push(`file ${romThere() ? 'rom there' : 'rom gone'}`);
                    return nodeRunFiles.readBytes(f);
                },
            },
            /* BizHawk takes two polls to exit after done.txt */
            alive: () => {
                const alive = polls++ < 2;
                events.push(`alive ${alive} ${romThere() ? 'rom there' : 'rom gone'}`);
                return alive;
            },
            kill: pid => events.push(`kill ${pid}`),
        };
        return { id, dir, snapshotDir, host, events };
    }

    /** A host for a run folder under root: no install, no start. */
    function fakeHostless(): BizhawkHost {
        const never = () => {
            throw new Error('collect must not start or install BizHawk');
        };
        return {
            gameslateDir: () => path.join(root, 'GameSlate'),
            windowsPath: p => `W:${p}`,
            release: never,
            install: never,
            start: never,
            alive: () => false,
            kill: () => undefined,
            running: () => [],
            sleep: () => Promise.resolve(),
            now: () => 0,
            files: nodeRunFiles,
        };
    }

    it('files a finished run, then deletes its inputs once BizHawk has exited', async () => {
        const { id, dir, snapshotDir, host, events } = madeRun({ done: true });
        const snaps = await collectBizhawkRun({ host, runId: id, snapshotDir });
        expect([...snaps.keys()]).toEqual([5500]);
        expect(fs.readFileSync(path.join(snapshotDir, 'bizhawk-log.txt'), 'utf8')).toMatch(
            /snapshot 5500/,
        );
        /* filed while the inputs were there; deleted only after BizHawk was gone */
        expect(events[0]).toBe('file rom there');
        expect(events.filter(e => e.startsWith('alive true'))).toEqual([
            'alive true rom there',
            'alive true rom there',
        ]);
        expect(fs.readdirSync(dir).filter(f => /movie|rom/.test(f))).toEqual([]);
    });

    it("files a resumed run's log beside the full run's, never over it", async () => {
        const { id, snapshotDir, host } = madeRun({ resumeFrom: 5000, done: true });
        fs.mkdirSync(snapshotDir, { recursive: true });
        fs.writeFileSync(path.join(snapshotDir, 'bizhawk-log.txt'), 'the full run');
        await collectBizhawkRun({ host, runId: id, snapshotDir });
        expect(
            fs.readFileSync(path.join(snapshotDir, 'bizhawk-log-from-005000.txt'), 'utf8'),
        ).toMatch(/snapshot 5500/);
        expect(fs.readFileSync(path.join(snapshotDir, 'bizhawk-log.txt'), 'utf8')).toBe(
            'the full run',
        );
    });

    it.each([
        [5000, 4000, /resumed at 5000, not --resume 4000/],
        [undefined, 4000, /played from the start, not --resume 4000/],
    ])(
        'refuses a --resume the run was not started with (run %s, asked %s)',
        async (resumeFrom, asked, why) => {
            const { id, snapshotDir, host } = madeRun({ resumeFrom, done: true });
            await expect(
                collectBizhawkRun({ host, runId: id, snapshotDir, resumeFrom: asked }),
            ).rejects.toThrow(why);
            expect(fs.existsSync(snapshotDir)).toBe(false);
        },
    );

    it('keeps what an unfinished run took, leaves its inputs, and fails', async () => {
        const { id, dir, snapshotDir, host } = madeRun({ done: false });
        await expect(collectBizhawkRun({ host, runId: id, snapshotDir })).rejects.toThrow(
            /hasn't finished \(no done.txt in W:.*\): if it still plays, collect again once it is done \(kept the 1 snapshots taken, to frame 5500/,
        );
        expect(fs.existsSync(path.join(snapshotDir, '005500', 'rdram.bin'))).toBe(true);
        expect(fs.readdirSync(dir)).toEqual(expect.arrayContaining(['movie.bk2', 'rom.z64']));
    });

    it("refuses another movie's run, or one that isn't there", async () => {
        const { id, host } = madeRun({ done: true });
        await expect(
            collectBizhawkRun({ host, runId: id, snapshotDir: path.join(root, 'other') }),
        ).rejects.toThrow(/is for .*snapshots, not this movie and ROM's .*other/);
        await expect(
            collectBizhawkRun({ host, runId: '1', snapshotDir: path.join(root, 'snapshots') }),
        ).rejects.toThrow(/no BizHawk run 1 to collect/);
    });
});
