import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    type Exec,
    LAUNCH_CHECK_MS,
    PC_ROOT,
    bizhawkHostFlag,
    bizhawkHostFor,
    fromContainer,
    gamescopeAlive,
    pcBizhawkHost,
    pcKillScript,
    pcStartScript,
    pullArgs,
} from './pc-host.js';
import { windowsBizhawkHost } from './windows-bizhawk-host.js';

/* `drive tas --host pc` without a PC: ssh and rsync are injected, and the PC's home is a folder here */

const TARGET = 'user@pc.local';
const SSH_OPTIONS = [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'ServerAliveInterval=5',
    '-o',
    'ServerAliveCountMax=3',
];
const SSH = `ssh ${SSH_OPTIONS.join(' ')}`;
let root = '';
let mirror = '';
let home = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-host-'));
    mirror = path.join(root, 'mirror');
    home = path.join(root, 'home');
    fs.mkdirSync(path.join(home, PC_ROOT), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/* rsync as the host calls it, to the "PC" home folder here instead of over ssh */
function localRsync(args: readonly string[]): string {
    const local = args
        .filter((a, i) => a !== '-e' && args[i - 1] !== '-e')
        .map(a => (a.startsWith(`${TARGET}:`) ? path.join(home, a.slice(TARGET.length + 1)) : a));
    return execFileSync('rsync', local, { encoding: 'utf8' });
}

/* an ssh script run by a shell here, with the "PC" home as its home */
const localSsh = (script: string) =>
    execFileSync('sh', ['-s'], {
        input: script,
        encoding: 'utf8',
        env: { ...process.env, HOME: home },
    });

interface Call {
    file: string;
    args: readonly string[];
    input?: string;
}

function recording(reply: (call: Call) => string): { exec: Exec; calls: Call[] } {
    const calls: Call[] = [];
    return {
        calls,
        exec: (file, args, input) => {
            const call = { file, args, input };
            calls.push(call);
            return reply(call);
        },
    };
}

const BIZHAWK = () => path.join(mirror, 'emulators', 'BizHawk-2.9.1');
const RUN = () => path.join(mirror, 'runs', '17');

function writeRun(): void {
    fs.mkdirSync(path.join(BIZHAWK(), 'Firmware'), { recursive: true });
    fs.writeFileSync(path.join(BIZHAWK(), 'config.ini'), '{}');
    fs.writeFileSync(path.join(BIZHAWK(), 'Firmware', 'gameslate-psx-abc.bin'), 'bios');
    fs.mkdirSync(RUN(), { recursive: true });
    for (const f of ['movie.bk2', 'rom.cue', 'rom.track01.bin', 'snapshots.lua'])
        fs.writeFileSync(path.join(RUN(), f), f);
}

const ssh = (call: Call) => call.file === 'ssh';
const scriptHas = (text: string) => (call: Call) => call.input?.includes(text) === true;

describe('the gaming PC as a BizHawk host', () => {
    it.each([
        [undefined, 'windows'],
        ['windows', 'windows'],
        ['pc', 'pc'],
    ] as const)('reads --host %s as %s', (flag, host) => expect(bizhawkHostFlag(flag)).toBe(host));

    it('runs on the PC GAMESLATE_PC names, and says so when it is unset', () => {
        expect(bizhawkHostFor(undefined, () => undefined)).toBe(windowsBizhawkHost);
        expect(bizhawkHostFor('pc', () => TARGET).remote?.machine).toBe('PC');
        expect(() => bizhawkHostFor('pc', () => undefined)).toThrow(/GAMESLATE_PC is not set/);
    });

    it('refuses a --host it does not know', () => {
        expect(() => bizhawkHostFlag('mac')).toThrow(/--host mac: windows \(the default\) or pc/);
    });

    it('copies the run, config and firmware there for its user alone, fetches back all but the inputs, then deletes it there', () => {
        writeRun();
        const { exec } = recording(call =>
            call.file === 'rsync' ? localRsync(call.args) : localSsh(call.input ?? ''),
        );
        const host = pcBizhawkHost(TARGET, { exec, mirror, wait: () => undefined });
        host.remote?.push(RUN(), BIZHAWK());
        const there = (rel: string) => path.join(home, PC_ROOT, rel);
        expect(fs.readFileSync(there('runs/17/rom.track01.bin'), 'utf8')).toBe('rom.track01.bin');
        expect(fs.existsSync(there('emulators/BizHawk-2.9.1/Firmware/gameslate-psx-abc.bin'))).toBe(
            true,
        );
        expect(fs.statSync(there('runs/17')).mode & 0o777).toBe(0o700);
        expect(fs.statSync(there('runs/17/rom.track01.bin')).mode & 0o777).toBe(0o600);

        /* BizHawk writes its outputs there; the run's own copies here are deleted after it */
        for (const f of ['600.ram', '600.png', 'log.txt', 'done.txt'])
            fs.writeFileSync(there(`runs/17/${f}`), f);
        /* a link written there would be filed as what it points at here */
        fs.symlinkSync(path.join(root, 'secret'), there('runs/17/1200.png'));
        for (const f of ['movie.bk2', 'rom.cue', 'rom.track01.bin', 'snapshots.lua'])
            fs.rmSync(path.join(RUN(), f));
        host.remote?.pull(RUN());
        expect(fs.readdirSync(RUN()).sort()).toEqual(['600.png', '600.ram', 'done.txt', 'log.txt']);

        host.remote?.remove(RUN());
        expect(fs.existsSync(there('runs/17'))).toBe(false);
        expect(fs.existsSync(there('emulators/BizHawk-2.9.1/config.ini'))).toBe(true);
    });

    it('fetches the log and done.txt first, then the rest: never the inputs, never a link', () => {
        const files = ['-a', '--no-links', '--no-devices', '--no-specials', '-e', SSH];
        const from = `${TARGET}:${PC_ROOT}/runs/17/`;
        expect(pullArgs(TARGET, mirror, RUN())).toEqual([
            [...files, '--include=log.txt', '--include=done.txt', '--exclude=*', from, `${RUN()}/`],
            [
                ...files,
                '--exclude=movie.bk2',
                '--exclude=rom.*',
                '--exclude=resume.state',
                '--exclude=snapshots.lua',
                '--exclude=log.txt',
                '--exclude=done.txt',
                from,
                `${RUN()}/`,
            ],
        ]);
    });

    it('tries a failed pull again, takes files vanishing mid-copy as copied, and gives up after three', () => {
        const fails = (status: number) =>
            Object.assign(new Error(`rsync exited ${status}`), { status });
        const pull = (outcomes: number[]) => {
            const { exec, calls } = recording(() => {
                const status = outcomes.shift() ?? 0;
                if (status !== 0) throw fails(status);
                return '';
            });
            const waits: number[] = [];
            const host = pcBizhawkHost(TARGET, { exec, mirror, wait: ms => waits.push(ms) });
            return { run: () => host.remote?.pull(RUN()), calls, waits };
        };
        const flaky = pull([255, 0, 0]);
        flaky.run();
        expect(flaky.calls).toHaveLength(3);
        expect(flaky.waits).toEqual([2000]);
        const vanished = pull([24, 24]);
        vanished.run();
        expect(vanished.calls).toHaveLength(2);
        expect(() => pull([255, 255, 255]).run()).toThrow(/rsync exited 255/);
    });

    it('starts BizHawk under Mono in a headless gamescope by one ssh script, and records its PID', () => {
        const { exec, calls } = recording(call =>
            scriptHas('gamescope --backend headless')(call)
                ? '4242\n'
                : '4242 gamescope-wl headless\n',
        );
        const waits: number[] = [];
        const host = pcBizhawkHost(TARGET, { exec, mirror, wait: ms => waits.push(ms) });
        const pid = host.start(
            '/gs/emulators/BizHawk-2.9.1/EmuHawk.exe',
            [
                '--movie=/gs/runs/17/movie.bk2',
                '--lua=/gs/runs/17/snapshots.lua',
                '/gs/runs/17/rom.cue',
            ],
            '/gs/emulators/BizHawk-2.9.1',
            RUN(),
        );
        expect(pid).toBe(4242);
        expect(waits).toEqual([LAUNCH_CHECK_MS]);
        expect(calls.filter(scriptHas('gamescope --backend headless'))).toHaveLength(1);
        const [start] = calls;
        expect(start?.file).toBe('ssh');
        expect(start?.args).toEqual([...SSH_OPTIONS, TARGET, 'sh -s']);
        const script = start?.input ?? '';
        for (const part of [
            'if [ ! -f emulators/BizHawk-2.9.1/EmuHawkMono.sh ]; then',
            'podman image exists localhost/gs-bizhawk',
            "find emulators/BizHawk-2.9.1 -path '*/SaveRAM/*' -delete",
            `'/gs/emulators/BizHawk-2.9.1' '--movie=/gs/runs/17/movie.bk2' '--lua=/gs/runs/17/snapshots.lua' '/gs/runs/17/rom.cue' > runs/17/gamescope.log`,
            'echo $! > runs/17/gamescope.pid',
            '--network none',
            '--name "gs-bizhawk-$SID"',
            './EmuHawkMono.sh --mono-no-redirect --chromeless "$@"',
        ])
            expect(script).toContain(part);
        /* the shell reads it as written */
        execFileSync('sh', ['-n'], { input: script });
    });

    it('relaunches a launch that exited at once with no log, once only', () => {
        let started = 0;
        const { exec, calls } = recording(call => {
            if (!scriptHas('gamescope --backend headless')(call)) return '';
            started += 1;
            return `${100 + started}\n`;
        });
        const host = pcBizhawkHost(TARGET, { exec, mirror, wait: () => undefined });
        const pid = host.start(
            '/gs/emulators/BizHawk-2.9.1/EmuHawk.exe',
            [],
            '/gs/emulators/BizHawk-2.9.1',
            RUN(),
        );
        expect(started).toBe(2);
        expect(pid).toBe(102);
        expect(calls.filter(scriptHas('runs/17/log.txt'))).toHaveLength(2);
    });

    it("takes a launch whose check couldn't be made as started, rather than lose its PID", () => {
        let started = 0;
        const { exec } = recording(call => {
            if (!scriptHas('gamescope --backend headless')(call)) throw new Error('ssh: timed out');
            started += 1;
            return '101\n';
        });
        const host = pcBizhawkHost(TARGET, { exec, mirror, wait: () => undefined });
        expect(
            host.start(
                '/gs/emulators/BizHawk-2.9.1/EmuHawk.exe',
                [],
                '/gs/emulators/BizHawk-2.9.1',
                RUN(),
            ),
        ).toBe(101);
        expect(started).toBe(1);
    });

    it('takes a launch whose gamescope has gone but whose script logged as started', () => {
        let started = 0;
        const { exec } = recording(call => {
            if (!scriptHas('gamescope --backend headless')(call)) return 'log\n';
            started += 1;
            return '101\n';
        });
        const host = pcBizhawkHost(TARGET, { exec, mirror, wait: () => undefined });
        host.start(
            '/gs/emulators/BizHawk-2.9.1/EmuHawk.exe',
            [],
            '/gs/emulators/BizHawk-2.9.1',
            RUN(),
        );
        expect(started).toBe(1);
    });

    it.each([
        ['4242 gamescope-wl headless', true],
        ['  4242 gamescope headless', true],
        /* the player's session compositor, its PID reused: it leads a session, on a real display */
        ['4242 gamescope-wl', false],
        ['4242 bash headless', false],
        /* the PID reused by a process of another session */
        ['1 gamescope-wl headless', false],
        ['', false],
    ])('reads "%s" as our gamescope alive: %s', (out, alive) => {
        expect(gamescopeAlive(out, 4242)).toBe(alive);
    });

    it('stops only its own tree: the container its session named, then the gamescope while it leads that session', () => {
        const { exec, calls } = recording(() => '');
        pcBizhawkHost(TARGET, { exec, mirror }).kill(4242);
        expect(calls.filter(ssh).map(c => c.input)).toEqual([pcKillScript(4242)]);
        expect(pcKillScript(4242)).toContain('podman rm -f -t 5 gs-bizhawk-4242');
        expect(pcKillScript(4242)).toContain('*"--backend headless"*) mode=headless');
        expect(pcKillScript(4242)).toMatch(/^export XDG_RUNTIME_DIR=/);
        expect(pcKillScript(4242)).toContain(
            'if [ "${1:-}" = 4242 ] && [ "$mode" = headless ]; then case "${2:-}" in gamescope*) kill 4242;; esac; fi',
        );
        execFileSync('sh', ['-n'], { input: pcKillScript(4242) });
    });

    it("names the PC's EmuHawks, refusing output that isn't PIDs", () => {
        const host = (out: string) =>
            pcBizhawkHost(TARGET, { exec: recording(() => out).exec, mirror });
        expect(host('').running()).toEqual([]);
        expect(host('311\n312\n').running()).toEqual([311, 312]);
        expect(() => host('oops\n').running()).toThrow(/not a PID/);
    });

    it('maps the run folder to the container, refusing paths outside it and arguments a shell would read', () => {
        const host = pcBizhawkHost(TARGET, { exec: recording(() => '').exec, mirror });
        expect(host.windowsPath(path.join(RUN(), 'rom.cue'))).toBe('/gs/runs/17/rom.cue');
        expect(() => host.windowsPath(path.join(root, 'elsewhere'))).toThrow(/isn't a plain path/);
        expect(() => fromContainer('/etc/passwd')).toThrow(/isn't under \/gs/);
        expect(() =>
            pcStartScript({
                bizhawkDir: 'emulators/BizHawk-2.9.1',
                runDir: 'runs/17',
                args: ['$(reboot)'],
            }),
        ).toThrow(/isn't plain/);
        expect(() =>
            pcStartScript({ bizhawkDir: 'emulators/../..', runDir: 'runs/17', args: [] }),
        ).toThrow(/isn't a plain path/);
    });
});
