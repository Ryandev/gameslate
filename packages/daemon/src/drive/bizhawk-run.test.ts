import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    type BizhawkHost,
    collectBizhawkRun,
    ensureBizhawk,
    fileSnapshot,
    nodeRunFiles,
    passedFrame0,
    runBizhawkTas,
    snapshotFrames,
} from './bizhawk-run.js';
import { HEARTBEAT_PREFIX, snapshotLua } from './bizhawk.js';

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

describe('drive tas --emulator bizhawk', () => {
    it('installs the BizHawk a movie needs once, with an unattended config', () => {
        const { host, calls } = fakeHost({ finish: true, frames: [] });
        const dir = ensureBizhawk(host, '2.2.1');
        ensureBizhawk(host, '2.2.1');
        expect(calls).toEqual(['install https://example.com/2.2.1.zip']);
        expect(JSON.parse(fs.readFileSync(path.join(dir, 'config.ini'), 'utf8'))).toMatchObject({
            DispMethod: 1,
        });
    });

    it('clears save RAM an earlier run left, so the movie starts from its own or none', () => {
        const { host } = fakeHost({ finish: true, frames: [] });
        const dir = ensureBizhawk(host, '2.11.1');
        const saveRam = path.join(dir, 'N64', 'SaveRAM');
        fs.mkdirSync(saveRam, { recursive: true });
        fs.writeFileSync(path.join(saveRam, 'Star Fox 64 (USA).SaveRAM'), 'medals');
        fs.writeFileSync(path.join(saveRam, 'Star Fox 64 (USA).SaveRAM.bak'), 'medals');
        ensureBizhawk(host, '2.11.1');
        expect(fs.readdirSync(saveRam)).toEqual([]);
    });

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

    it('refuses a dump that is not the console RAM', () => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'bizhawk-'));
        const misread = Buffer.alloc(0x800000);
        misread.writeUInt32BE(0x12345678, 0x100);
        fs.writeFileSync(path.join(root, '100.rdram'), misread);
        expect(() => fileSnapshot(root, 100, path.join(root, 'snaps'))).toThrow(
            /osRomBase missing/,
        );
        fs.writeFileSync(path.join(root, '101.rdram'), Buffer.alloc(0x7ff000));
        expect(() => fileSnapshot(root, 101, path.join(root, 'snaps'))).toThrow(
            /osRomBase missing/,
        );
    });

    /* Banjo-Kazooie's 100% (3260M) resets the console: frame 21911's dump was all zeros, and the
     * whole run's 337 other snapshots were lost when filing stopped there */
    it('files a reset frame, whose RAM the emulator has cleared, without a screen', () => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'bizhawk-'));
        fs.writeFileSync(path.join(root, '100.rdram'), Buffer.alloc(0x800000));
        const filed = fileSnapshot(root, 100, path.join(root, 'snaps'));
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
describe('a BizHawk run on a loaded WSL host', () => {
    const errno = (code: string) => Object.assign(new Error(`${code}: i/o error`), { code });

    /** fails `size` or `read` of the files whose name ends with `name`, `times` times (Infinity: always) */
    function flakyFiles(name: string, code: string, times: number) {
        let left = times;
        const tries = { size: 0, read: 0 };
        const flaky =
            <T>(op: 'size' | 'read', real: (f: string) => T) =>
            (f: string): T => {
                if (f.endsWith(name)) {
                    tries[op]++;
                    if (left-- > 0) throw errno(code);
                }
                return real(f);
            };
        return {
            files: {
                size: flaky('size', nodeRunFiles.size),
                read: flaky('read', nodeRunFiles.read),
            },
            tries,
        };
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
    const run = (host: BizhawkHost, log: (line: string) => void = () => undefined) =>
        runBizhawkTas({
            host,
            header,
            ...inputs(),
            frames: [1640],
            snapshotDir: path.join(root, 'snapshots'),
            log,
            timeoutMs: 60_000,
        });

    it('retries a transient EIO reading the run folder, and the run goes on', async () => {
        const { host, calls } = fakeHost({ finish: true, frames: [1640] });
        const flaky = flakyFiles('done.txt', 'EIO', 4);
        const snaps = await run({ ...host, files: flaky.files });
        expect([...snaps.keys()]).toEqual([1640]);
        expect(flaky.tries.size).toBe(5);
        /* stopped only by the cleanup after done.txt */
        expect(calls.filter(c => c.startsWith('kill'))).toEqual(['kill 4242']);
    });

    it('retries a transient EIO reading the finished log', async () => {
        const { host } = fakeHost({ finish: true, frames: [1640] });
        const flaky = flakyFiles('log.txt', 'EAGAIN', 1);
        const snaps = await run({ ...host, files: flaky.files });
        expect([...snaps.keys()]).toEqual([1640]);
        expect(flaky.tries.read).toBe(2);
    });

    it('fails at once on an error a retry cannot fix, and stops BizHawk', async () => {
        const { host, calls } = fakeHost({ finish: true, frames: [1640] });
        const flaky = flakyFiles('done.txt', 'EACCES', Infinity);
        await expect(run({ ...host, files: flaky.files })).rejects.toThrow(/^EACCES/);
        expect(flaky.tries.size).toBe(1);
        expect(calls).toContain('kill 4242');
    });

    it('gives up after 5 transient failures, leaving BizHawk running and saying where it is', async () => {
        const { host, calls } = fakeHost({ finish: true, frames: [1640] });
        const flaky = flakyFiles('done.txt', 'EIO', Infinity);
        const err = await run({ ...host, files: flaky.files }).catch((e: unknown) => e);
        expect(flaky.tries.size).toBe(5);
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
        const lost: BizhawkHost = {
            ...host,
            alive: () => {
                throw new Error('UtilAcceptVsock: accept4 failed 110');
            },
        };
        await expect(run(lost)).rejects.toThrow(
            /^couldn't ask Windows whether BizHawk is running: UtilAcceptVsock: accept4 failed 110\n.*was left running.*Stop-Process -Id 4242$/s,
        );
        expect(calls.filter(c => c.startsWith('kill'))).toEqual([]);
    });

    it('says where the run is as BizHawk starts, before anything can end the command', async () => {
        const { host } = fakeHost({ finish: true, frames: [1640] });
        const lines: string[] = [];
        await run(host, line => lines.push(line));
        const { id, dir } = theRun();
        expect(lines).toContainEqual(
            expect.stringMatching(
                new RegExp(
                    `^BizHawk 2\\.2\\.1 running: BizHawk run ${id} \\(Windows PID 4242\\) writes to W:${dir}.*--collect ${id}.*Stop-Process -Id 4242$`,
                ),
            ),
        );
    });

    it('names the run, its folder and PID when a run it stopped fails too', async () => {
        const { host } = fakeHost({ finish: false, frames: [] });
        const err = await runBizhawkTas({
            host,
            header,
            ...inputs(),
            frames: [1640],
            snapshotDir: path.join(root, 'snapshots'),
            log: () => undefined,
            timeoutMs: 5000,
        }).catch((e: unknown) => e);
        const { id, dir } = theRun();
        expect(String(err)).toContain(
            `ran past 5000 ms; stopped it\nBizHawk run ${id} (Windows PID 4242) writes to W:${dir}; it was stopped (if it still runs: Stop-Process -Id 4242)`,
        );
    });

    it('collects a run it lost sight of once BizHawk has finished it', async () => {
        const { host } = fakeHost({ finish: false, frames: [1640] });
        const snapshotDir = path.join(root, 'snapshots');
        const lost: BizhawkHost = {
            ...host,
            alive: () => {
                throw new Error('UtilAcceptVsock: accept4 failed 110');
            },
        };
        await expect(run(lost)).rejects.toThrow(/left running/);
        const { id, dir } = theRun();
        /* BizHawk plays on to the end */
        fs.writeFileSync(path.join(dir, 'done.txt'), 'done');
        const snaps = await collectBizhawkRun({ host, runId: id, snapshotDir });
        expect([...snaps.keys()]).toEqual([1640]);
        expect(fs.existsSync(path.join(snapshotDir, '001640', 'rdram.bin'))).toBe(true);
        expect(fs.readFileSync(path.join(snapshotDir, 'bizhawk-log.txt'), 'utf8')).toMatch(
            /snapshot 1640/,
        );
        expect(fs.readdirSync(dir).filter(f => /movie|rom/.test(f))).toEqual([]);
    });

    it('keeps what an unfinished run took when collecting it, and fails', async () => {
        const { host } = fakeHost({ finish: false, frames: [1640] });
        const snapshotDir = path.join(root, 'snapshots');
        await expect(
            run({
                ...host,
                alive: () => {
                    throw new Error('interop down');
                },
            }),
        ).rejects.toThrow(/left running/);
        const { id, dir } = theRun();
        await expect(collectBizhawkRun({ host, runId: id, snapshotDir })).rejects.toThrow(
            /hasn't finished \(no done.txt in W:.*\): if it still plays, collect again once it is done \(kept the 1 snapshots taken, to frame 1640/,
        );
        expect(fs.existsSync(path.join(snapshotDir, '001640', 'rdram.bin'))).toBe(true);
        /* BizHawk may still be reading them */
        expect(fs.readdirSync(dir)).toEqual(expect.arrayContaining(['movie.bk2', 'rom.z64']));
    });

    it("refuses to collect another movie's run, or one that isn't there", async () => {
        const { host } = fakeHost({ finish: true, frames: [1640] });
        await run(host);
        const { id } = theRun();
        await expect(
            collectBizhawkRun({ host, runId: id, snapshotDir: path.join(root, 'other') }),
        ).rejects.toThrow(/is for .*snapshots, not this movie and ROM's .*other/);
        await expect(
            collectBizhawkRun({ host, runId: '1', snapshotDir: path.join(root, 'snapshots') }),
        ).rejects.toThrow(/no BizHawk run 1 to collect/);
    });
});
