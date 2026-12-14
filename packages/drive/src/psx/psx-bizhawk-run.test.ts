import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectBizhawkMovie } from '../common/bizhawk-collect.js';
import { type BizhawkHost, runBizhawkMovie } from '../common/bizhawk-run.js';
import { nodeRunFiles } from '../common/run-files.js';
import { loadSeries } from '../common/snapshot-series.js';
import { parsePokeIn, writePokes } from '../common/poke.js';
import { PSX_BIOS_BYTES, biosConfig, installPsxBios, sha1Of } from './psx-bios.js';
import { PSX_LUA_RAM, psxBizhawkConsole } from './psx-bizhawk.js';
import { PSX_SERIES } from './psx-codes.js';

/* The PS1's side of a BizHawk run end to end, on a Windows whose BizHawk writes what the Lua would */

const RAM_BYTES = 0x200000;
const BIOS = Buffer.alloc(PSX_BIOS_BYTES, 3);
const INSTALLED = { sha1: sha1Of(BIOS), name: 'SCPH-TEST', region: 'U' as const, bytes: BIOS };
const header = new Map([
    ['emuVersion', 'Version 2.9.1'],
    ['Core', 'Nymashock'],
]);

let root = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'psx-bizhawk-run-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

interface FakeRun {
    frames: number[];
    finish: boolean;
    /** the BIOS BizHawk "booted": its dump */
    bios?: Buffer;
    /** the dump finished (the log says so) */
    dumped?: boolean;
    zeroRam?: boolean;
    /** frames with no screenshot */
    noShot?: number[];
    logLines?: string[];
    /** alive() fails as WSL's interop does */
    lost?: boolean;
}

function fakeHost(run: FakeRun) {
    let clock = 0;
    let running = false;
    const host: BizhawkHost = {
        gameslateDir: () => path.join(root, 'GameSlate'),
        windowsPath: p => `W:${p}`,
        release: () => {
            throw new Error('no download in a test');
        },
        install: () => {
            throw new Error('no download in a test');
        },
        start: (_exe, args) => {
            running = true;
            const lua = args.find(a => a.startsWith('--lua='))?.slice('--lua=W:'.length) ?? '';
            const out = path.dirname(lua);
            fs.writeFileSync(path.join(out, 'bios.rom'), run.bios ?? BIOS);
            for (const f of run.frames) {
                const ram = Buffer.alloc(RAM_BYTES);
                if (!run.zeroRam) ram.writeUInt32LE(0x8006c684, 0x68800);
                fs.writeFileSync(path.join(out, `${f}.ram`), ram);
                if (!run.noShot?.includes(f)) fs.writeFileSync(path.join(out, `${f}.png`), 'png');
            }
            const lines = [
                'system PSX movie PLAY',
                ...(run.dumped === false ? [] : ['bios dumped']),
                ...(run.logLines ?? []),
                ...run.frames.map(f => `snapshot ${f}`),
            ];
            fs.writeFileSync(path.join(out, 'log.txt'), `${lines.join('\n')}\n`);
            if (run.finish) fs.writeFileSync(path.join(out, 'done.txt'), 'done');
            return 4242;
        },
        alive: () => {
            if (run.lost) throw new Error('UtilAcceptVsock: accept4 failed 110');
            return running;
        },
        kill: () => {
            running = false;
        },
        running: () => [],
        sleep: () => {
            clock += 60_000;
            return Promise.resolve();
        },
        now: () => clock,
        files: nodeRunFiles,
    };
    /* a BizHawk already installed: the run only writes its config */
    fs.mkdirSync(path.join(root, 'GameSlate', 'emulators', 'BizHawk-2.9.1'), { recursive: true });
    fs.writeFileSync(
        path.join(root, 'GameSlate', 'emulators', 'BizHawk-2.9.1', 'EmuHawk.exe'),
        'MZ',
    );
    return { host };
}

function disc(): string {
    fs.writeFileSync(path.join(root, 'game.bin'), 'disc');
    const cue = path.join(root, 'game.cue');
    fs.writeFileSync(cue, 'FILE "game.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n');
    return cue;
}

function psxConsole(pokes = [] as ReturnType<typeof parsePokeIn>[]) {
    return psxBizhawkConsole({
        watches: [],
        pokes,
        bios: INSTALLED,
        biosConfig: dir => biosConfig('U', `W:${installPsxBios(dir, INSTALLED)}`),
    });
}

const snapshotDir = () => path.join(root, 'snapshots');
const runDir = () => {
    const runs = path.join(root, 'GameSlate', 'runs');
    return path.join(runs, fs.readdirSync(runs)[0] ?? '');
};
const left = () => fs.readdirSync(runDir()).filter(f => /^(bios\.rom|rom\.|movie\.bk2)/.test(f));

function play(run: FakeRun, console = psxConsole()) {
    const { host } = fakeHost(run);
    const movie = path.join(root, 'vs.bk2');
    fs.writeFileSync(movie, 'bk2');
    return {
        host,
        result: runBizhawkMovie({
            host,
            header,
            moviePath: movie,
            game: disc(),
            frames: run.frames,
            snapshotDir: snapshotDir(),
            log: () => undefined,
            timeoutMs: 3_600_000,
            console,
        }),
    };
}

describe('a PlayStation movie replayed in BizHawk', () => {
    it('files each frame as a PS1 sample, chooses the BIOS in config.ini, and leaves no copy of BIOS or disc', async () => {
        const { result } = play({ frames: [600, 1200], finish: true });
        const snaps = await result;
        expect([...snaps.keys()]).toEqual([600, 1200]);
        expect(fs.readdirSync(snaps.get(600) ?? '').sort()).toEqual([
            'ram.bin',
            'ram.json',
            'sample.json',
            'screen.png',
        ]);
        const bizhawk = path.join(root, 'GameSlate', 'emulators', 'BizHawk-2.9.1');
        const config: unknown = JSON.parse(
            fs.readFileSync(path.join(bizhawk, 'config.ini'), 'utf8'),
        );
        expect(config).toMatchObject({
            FirmwareUserSpecifications: {
                'PSX+U': `W:${path.join(bizhawk, 'Firmware', `gameslate-psx-${INSTALLED.sha1}.bin`)}`,
            },
        });
        expect(left()).toEqual([]);
    });

    it('runs on a remote host (the PC): the run copied there, what BizHawk wrote fetched back and filed, no copy left there', async () => {
        const { host: windows } = fakeHost({ frames: [600, 1200], finish: true });
        const pc = path.join(root, 'pc');
        const local = path.join(root, 'GameSlate');
        const there = (p: string) => path.join(pc, path.relative(local, p));
        const inputs = /^(movie\.bk2|rom\.|snapshots\.lua)/;
        const pulls: string[] = [];
        const host: BizhawkHost = {
            ...windows,
            /* BizHawk writes on the PC: what the fake wrote here moves there */
            start: (exe, args, workingDir, outDir = '') => {
                const pid = windows.start(exe, args, workingDir);
                for (const f of fs.readdirSync(outDir).filter(f => !inputs.test(f)))
                    fs.renameSync(path.join(outDir, f), path.join(there(outDir), f));
                return pid;
            },
            remote: {
                push: (outDir, bizhawkDir) => {
                    fs.cpSync(outDir, there(outDir), { recursive: true });
                    fs.cpSync(bizhawkDir, there(bizhawkDir), { recursive: true });
                },
                pull: outDir => {
                    pulls.push(outDir);
                    for (const f of fs.readdirSync(there(outDir)).filter(f => !inputs.test(f)))
                        fs.copyFileSync(path.join(there(outDir), f), path.join(outDir, f));
                },
                remove: outDir => fs.rmSync(there(outDir), { recursive: true }),
                machine: 'PC',
                stopHint: pid => `kill ${pid}`,
            },
        };
        const movie = path.join(root, 'vs.bk2');
        fs.writeFileSync(movie, 'bk2');
        const snaps = await runBizhawkMovie({
            host,
            header,
            moviePath: movie,
            game: disc(),
            frames: [600, 1200],
            snapshotDir: snapshotDir(),
            log: () => undefined,
            timeoutMs: 3_600_000,
            console: psxConsole(),
        });
        expect([...snaps.keys()]).toEqual([600, 1200]);
        expect(fs.readFileSync(path.join(snaps.get(600) ?? '', 'screen.png'), 'utf8')).toBe('png');
        expect(pulls.length).toBeGreaterThan(0);
        /* the run folder there, with its disc, movie and BIOS dump, is gone; the config stays */
        expect(fs.readdirSync(path.join(pc, 'runs'))).toEqual([]);
        expect(fs.existsSync(path.join(pc, 'emulators', 'BizHawk-2.9.1', 'config.ini'))).toBe(true);
        expect(left()).toEqual([]);
    });

    it("fails a finished remote run whose files can't be fetched back, rather than file partial copies", async () => {
        const { host: windows } = fakeHost({ frames: [600], finish: true });
        let pulls = 0;
        const host: BizhawkHost = {
            ...windows,
            remote: {
                push: () => undefined,
                /* the polls' pulls work; the last, once BizHawk has stopped, doesn't */
                pull: () => {
                    pulls += 1;
                    if (pulls > 1)
                        throw new Error('ssh: connect to host pc.local: No route to host');
                },
                remove: () => undefined,
                machine: 'PC',
                stopHint: pid => `on the PC, kill ${pid}`,
            },
        };
        const movie = path.join(root, 'vs.bk2');
        fs.writeFileSync(movie, 'bk2');
        await expect(
            runBizhawkMovie({
                host,
                header,
                moviePath: movie,
                game: disc(),
                frames: [600],
                snapshotDir: snapshotDir(),
                log: () => undefined,
                timeoutMs: 3_600_000,
                console: psxConsole(),
            }),
        ).rejects.toThrow(
            /couldn't fetch the run's files from where BizHawk ran.*No route to host[^]*\(PC PID 4242\)/,
        );
        expect(fs.existsSync(path.join(snapshotDir(), '000600'))).toBe(false);
        expect(left()).toEqual([]);
    });

    it('refuses a run that booted another BIOS, and files none of its frames', async () => {
        const other = Buffer.alloc(PSX_BIOS_BYTES, 4);
        const { result } = play({ frames: [600], finish: true, bios: other });
        await expect(result).rejects.toThrow(`booted a BIOS with sha1 ${sha1Of(other)}`);
        expect(fs.existsSync(snapshotDir()) ? fs.readdirSync(snapshotDir()) : []).not.toContain(
            '000600',
        );
        expect(left()).toEqual([]);
    });

    it('refuses a run whose every RAM dump is empty', async () => {
        const { result } = play({ frames: [600, 1200], finish: true, zeroRam: true });
        await expect(result).rejects.toThrow(/every RAM dump of this run is empty/);
    });

    it.each<[string, FakeRun]>([
        ['stalls before its first snapshot', { frames: [], finish: false }],
        ['stalls while the dump is half written', { frames: [], finish: false, dumped: false }],
        ['logs a script error', { frames: [600], finish: true, logLines: ['error bad read'] }],
        ['takes a frame with no screenshot', { frames: [600], finish: true, noShot: [600] }],
    ])('leaves no copy of the BIOS when it %s', async (_name, run) => {
        const { result } = play(run);
        await expect(result).rejects.toThrow();
        expect(left()).toEqual([]);
    });

    it('is filed by a --collect after the tool lost sight of it, partial then whole, leaving no BIOS copy', async () => {
        const { host, result } = play({ frames: [600], finish: false, lost: true });
        await expect(result).rejects.toThrow(/couldn't ask Windows/);
        /* BizHawk plays on: its dump and inputs stay while it may still read them */
        expect(left()).toContain('bios.rom');
        const runId = path.basename(runDir());
        const collect = () =>
            collectBizhawkMovie({ host, console: psxConsole(), runId, snapshotDir: snapshotDir() });
        /* still playing: the frames so far are filed, the BIOS checked and its dump gone */
        await expect(collect()).rejects.toThrow(/hasn't finished.*kept the 1 snapshots/);
        expect(left()).not.toContain('bios.rom');
        fs.writeFileSync(path.join(runDir(), 'done.txt'), 'done');
        const whole = { ...host, alive: () => false };
        const snaps = await collectBizhawkMovie({
            host: whole,
            console: psxConsole(),
            runId,
            snapshotDir: snapshotDir(),
        });
        expect([...snaps.keys()]).toEqual([600]);
        expect(left()).toEqual([]);
    });

    it("leaves no copy of the BIOS when a --collect can't file the run (its script failed)", async () => {
        const { host, result } = play({
            frames: [600],
            finish: false,
            lost: true,
            logLines: ['error bad read'],
        });
        await expect(result).rejects.toThrow(/couldn't ask Windows/);
        const runId = path.basename(runDir());
        fs.writeFileSync(path.join(runDir(), 'done.txt'), 'done');
        await expect(
            collectBizhawkMovie({
                host: { ...host, alive: () => false },
                console: psxConsole(),
                runId,
                snapshotDir: snapshotDir(),
            }),
        ).rejects.toThrow(/script failed: bad read/);
        expect(left()).not.toContain('bios.rom');
    });

    it('marks a poked PS1 series, which find and codes then read only with --poked allow', async () => {
        const poke = parsePokeIn(PSX_LUA_RAM, '600:u8@0x8005e240=1');
        writePokes(snapshotDir(), [poke], [], []);
        const { result } = play({ frames: [600, 700], finish: true }, psxConsole([poke]));
        await result;
        expect(() => loadSeries(snapshotDir(), { ...PSX_SERIES, allowPoked: false })).toThrow(
            /poke/,
        );
        expect(
            loadSeries(snapshotDir(), { ...PSX_SERIES, allowPoked: true }).map(s => s.frame),
        ).toEqual([600, 700]);
    });
});
