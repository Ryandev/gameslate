import { spawnSync } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    parseBinaryVdf,
    readShortcuts,
    runCli,
    shortcutCommand,
    shortcutGameId,
} from '../deploy/gs-shortcuts.mjs';

/* A hand-made shortcuts.vdf, in Steam's binary VDF: type byte, NUL-terminated key, value. */
type Field = ['str', string, string] | ['int', string, number] | ['u64', string, bigint];

const cstr = (s: string) => Buffer.concat([Buffer.from(s, 'utf8'), Buffer.from([0])]);

function entry(index: number, fields: Field[]): Buffer {
    const parts = [Buffer.from([0x00]), cstr(String(index))];
    for (const [kind, key, value] of fields) {
        if (kind === 'str') parts.push(Buffer.from([0x01]), cstr(key), cstr(value));
        if (kind === 'int') {
            const v = Buffer.alloc(4);
            v.writeUInt32LE(value);
            parts.push(Buffer.from([0x02]), cstr(key), v);
        }
        if (kind === 'u64') {
            const v = Buffer.alloc(8);
            v.writeBigUInt64LE(value);
            parts.push(Buffer.from([0x07]), cstr(key), v);
        }
    }
    /* Steam's empty tags map sits between the fields and the entry's end */
    parts.push(Buffer.from([0x00]), cstr('tags'), Buffer.from([0x08, 0x08]));
    return Buffer.concat(parts);
}

function vdf(entries: Buffer[]): Buffer {
    return Buffer.concat([
        Buffer.from([0x00]),
        cstr('shortcuts'),
        ...entries,
        Buffer.from([0x08, 0x08]),
    ]);
}

const ROM = '"/home/user/.local/share/chimera/content/n64/Mario Kart 64.z64"';
const N64 = entry(0, [
    ['int', 'appid', 0xf0e1d2c3],
    ['str', 'AppName', 'Mario Kart 64'],
    ['str', 'Exe', '"/home/user/.local/bin/n64-mabel"'],
    ['str', 'StartDir', '"/home/user/.local/bin"'],
    ['str', 'icon', ''],
    ['int', 'IsHidden', 0],
    ['str', 'LaunchOptions', ROM],
    ['u64', 'LastPlayTime', 1n],
]);
/* an older Steam's lower-case keys, a %command% launch option and an unquoted exe */
const PD = entry(1, [
    ['int', 'AppId', 12345],
    ['str', 'appname', 'Perfect Dark'],
    ['str', 'exe', '/home/user/Games/PerfectDark/pd.pal.x86_64'],
    ['str', 'StartDir', '/home/user/Games/PerfectDark/'],
    ['str', 'launchoptions', 'DEBUG=1 %command% --fullscreen'],
]);

describe('gs-shortcuts: reading shortcuts.vdf', () => {
    it("reads each shortcut's app id, name, exe, start folder and launch options", () => {
        expect(readShortcuts(vdf([N64, PD]))).toEqual([
            {
                appId: 0xf0e1d2c3,
                name: 'Mario Kart 64',
                exe: '"/home/user/.local/bin/n64-mabel"',
                startDir: '"/home/user/.local/bin"',
                launchOptions: ROM,
            },
            {
                appId: 12345,
                name: 'Perfect Dark',
                exe: '/home/user/Games/PerfectDark/pd.pal.x86_64',
                startDir: '/home/user/Games/PerfectDark/',
                launchOptions: 'DEBUG=1 %command% --fullscreen',
            },
        ]);
    });

    it('builds the command Steam runs: exe then options, or the exe in place of %command%', () => {
        const [n64, pd] = readShortcuts(vdf([N64, PD]));
        expect(n64 && shortcutCommand(n64)).toEqual({
            cwd: '/home/user/.local/bin',
            command: `"/home/user/.local/bin/n64-mabel" ${ROM}`,
        });
        expect(pd && shortcutCommand(pd)).toEqual({
            cwd: '/home/user/Games/PerfectDark/',
            command: 'DEBUG=1 "/home/user/Games/PerfectDark/pd.pal.x86_64" --fullscreen',
        });
    });

    it("gives Steam's 64-bit game id past 32-bit arithmetic", () => {
        /* worked out apart from the code: (0xf0e1d2c3 << 32) | 0x02000000 */
        expect(shortcutGameId(0xf0e1d2c3)).toBe('17357386173856612352');
    });

    it('refuses a file cut short or with a value type it does not know', () => {
        const whole = vdf([N64]);
        expect(() => parseBinaryVdf(whole.subarray(0, whole.length - 3))).toThrow(/ends early/);
        const odd = Buffer.from(whole);
        odd[odd.indexOf(cstr('icon')) - 1] = 0x05;
        expect(() => parseBinaryVdf(odd)).toThrow(/unknown value type 5/);
    });

    it('refuses a command that would span lines', () => {
        expect(() =>
            shortcutCommand({
                appId: 1,
                name: 'x',
                exe: '/bin/true',
                startDir: '/',
                launchOptions: 'a\nrm -rf ~',
            }),
        ).toThrow(/spans lines/);
    });
});

describe('gs-shortcuts: the command line gs-game calls', () => {
    function home(): string {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-shortcuts-'));
        const config = path.join(root, '.local/share/Steam/userdata/42/config');
        fs.mkdirSync(config, { recursive: true });
        fs.writeFileSync(path.join(config, 'shortcuts.vdf'), vdf([N64, PD]));
        return root;
    }

    it('lists app id, name and game id, and prints one shortcut start folder and command', () => {
        const h = home();
        expect(runCli(['list'], h).split('\n')[0]).toBe(
            '4041331395\tMario Kart 64\t17357386173856612352',
        );
        expect(runCli(['list'], h).split('\n')[1]).toBe(
            `12345\tPerfect Dark\t${shortcutGameId(12345)}`,
        );
        expect(runCli(['command', '12345'], h)).toBe(
            '/home/user/Games/PerfectDark/\nDEBUG=1 "/home/user/Games/PerfectDark/pd.pal.x86_64" --fullscreen\n',
        );
        expect(() => runCli(['command', '7'], h)).toThrow('0 shortcuts have app id 7');
    });

    it('fails naming the folder when Steam has no shortcuts.vdf', () => {
        const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-shortcuts-'));
        expect(() => runCli(['list'], empty)).toThrow(/no shortcuts\.vdf under .*userdata/);
    });

    it('runs as a script, exiting non-zero with its reason on stderr', () => {
        const script = fileURLToPath(new URL('../deploy/gs-shortcuts.mjs', import.meta.url));
        const ok = spawnSync(process.execPath, [script, 'command', '12345'], {
            encoding: 'utf8',
            env: { ...process.env, HOME: home() },
        });
        expect(ok.status).toBe(0);
        expect(ok.stdout.split('\n')[0]).toBe('/home/user/Games/PerfectDark/');
        const bad = spawnSync(process.execPath, [script, 'nope'], {
            encoding: 'utf8',
            env: { ...process.env, HOME: home() },
        });
        expect(bad.status).toBe(1);
        expect(bad.stderr).toContain('usage: gs-shortcuts.mjs');
    });
});

/** Lines of a bash script under `pipefail` that pipe into `grep -q`, which can exit before the
 * writer finishes: the writer's SIGPIPE then fails the pipeline, and the test reads as a miss. */
function pipesIntoQuietGrep(script: string): string[] {
    if (!/^set -[a-z]*o pipefail|^set -o pipefail/m.test(script)) return [];
    return script
        .split('\n')
        .filter(line => !line.trimStart().startsWith('#'))
        .filter(line => /\|\s*grep\s+(-[A-Za-z]*q|--quiet)\b/.test(line));
}

describe('deploy scripts', () => {
    it('pipe nothing into `grep -q` under pipefail (gs-reset-pairing, 2026-12-21)', () => {
        const deploy = fileURLToPath(new URL('../deploy/', import.meta.url));
        const scripts = fs
            .readdirSync(deploy)
            .map(name => path.join(deploy, name))
            .filter(file => fs.statSync(file).isFile())
            .map(file => ({ file, text: fs.readFileSync(file, 'utf8') }))
            .filter(({ text }) => text.startsWith('#!/usr/bin/env bash'));
        expect(scripts.length).toBeGreaterThanOrEqual(3);
        for (const { file, text } of scripts) expect(pipesIntoQuietGrep(text), file).toEqual([]);
    });

    it.each([
        ['set -euo pipefail\nss -l | grep -q x\n', 1],
        ['set -euo pipefail\nss -l | grep -cq x\n', 1],
        ['set -euo pipefail\n# ss -l | grep -q x\n', 0],
        ['set -eu\nss -l | grep -q x\n', 0],
        ['set -euo pipefail\nx=$(ss -l); grep -q y <<<"$x"\n', 0],
    ])('finds a quiet grep at the end of a pipe: %j', (script, found) => {
        expect(pipesIntoQuietGrep(script)).toHaveLength(found);
    });

    it('gs-game and the launch wrappers parse as bash', () => {
        const deploy = fileURLToPath(new URL('../deploy/', import.meta.url));
        const wrappers = fs.readdirSync(deploy).filter(n => n.endsWith('-mabel'));
        expect(wrappers.length).toBeGreaterThanOrEqual(5);
        for (const name of ['gs-game', ...wrappers]) {
            const file = path.join(deploy, name);
            const run = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
            expect(run.stderr, name).toBe('');
            expect(run.status, name).toBe(0);
        }
    });
});

/* gs-game stop kills only a headless gamescope it recorded, and what runs under it */
describe('gs-game stop', () => {
    const gsGame = fileURLToPath(new URL('../deploy/gs-game', import.meta.url));
    const STOP_TIMEOUT_MS = 30_000; /* room for a loaded machine; not a budget */

    function home(): string {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-'));
        const config = path.join(root, '.local/share/Steam/userdata/42/config');
        fs.mkdirSync(config, { recursive: true });
        fs.writeFileSync(path.join(config, 'shortcuts.vdf'), vdf([N64, PD]));
        const node = path.join(root, '.local/share/mabel/node/bin');
        fs.mkdirSync(node, { recursive: true });
        fs.symlinkSync(process.execPath, path.join(node, 'node'));
        fs.mkdirSync(path.join(root, '.cache/mabel/headless'), { recursive: true });
        /* Mabel's CLI as gs-game calls it: records each call with its DISPLAY; names the
         * emulator in <home>/emulator ("none" without it), and the headless RetroArch profile */
        const profile = path.join(root, 'ra-headless');
        fs.mkdirSync(path.join(profile, 'bin'), { recursive: true });
        fs.writeFileSync(
            path.join(profile, 'run.cfg'),
            `screenshot_directory = "${path.join(profile, 'screenshots')}"\n`,
        );
        const cli = path.join(root, '.local/bin/mabel');
        fs.mkdirSync(path.dirname(cli), { recursive: true });
        fs.writeFileSync(
            cli,
            [
                '#!/bin/sh',
                'echo "DISPLAY=$DISPLAY $*" >> "$HOME/mabel.log"',
                'case "$*" in',
                /* per game: <home>/emulator.<pid> names the emulator for a tree holding <pid> */
                '  "drive headless emulator "*)',
                '    shift 3; for p; do [ ! -f "$HOME/emulator.$p" ] || { cat "$HOME/emulator.$p"; exit 0; }; done',
                '    [ ! -f "$HOME/emulator-fails" ] || { echo "more than one emulator" >&2; exit 1; }',
                '    cat "$HOME/emulator" 2>/dev/null || echo none ;;',
                /* drive's own saveTargetOf, for the saves these tests import */
                '  "drive headless save-target "*.gci) echo retroarch ;;',
                '  "drive headless save-target "*/[0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F]) echo xenia ;;',
                '  "drive headless save-target "*) echo rpcs3 ;;',
                `  "drive headless profile retroarch") echo "${path.join(profile, 'bin')}" ;;`,
                'esac',
                '',
            ].join('\n'),
            { mode: 0o755 },
        );
        return root;
    }
    const calls = (h: string) =>
        fs.readFileSync(path.join(h, 'mabel.log'), 'utf8').trim().split('\n');

    /* a `sleep` first on gs-game's PATH that writes down how long it was asked for and returns: a
     * wait that runs out is held by its count, not sat through */
    function countedSleep(h: string) {
        const bin = path.join(h, 'counted-sleep');
        const slept = path.join(h, 'slept');
        fs.mkdirSync(bin);
        fs.writeFileSync(path.join(bin, 'sleep'), `#!/bin/sh\necho "$1" >> "${slept}"\n`, {
            mode: 0o755,
        });
        return {
            PATH: `${bin}:${process.env.PATH}`,
            waits: () => fs.readFileSync(slept, 'utf8').trim().split('\n'),
        };
    }

    /* gs-game headless with a gamescope that only writes down its arguments and ends */
    function gamescopeArgs(h: string, ...more: string[]) {
        const bin = path.join(h, 'fake-bin');
        fs.mkdirSync(bin);
        const args = path.join(h, 'gamescope-args');
        const game = entry(0, [
            ['int', 'AppId', 12345],
            ['str', 'appname', 'Perfect Dark'],
            ['str', 'exe', '/home/user/pd.x86_64'],
            ['str', 'StartDir', h],
        ]);
        const config = path.join(h, '.local/share/Steam/userdata/42/config');
        fs.writeFileSync(path.join(config, 'shortcuts.vdf'), vdf([game]));
        fs.writeFileSync(
            path.join(bin, 'gamescope'),
            `#!/bin/sh\nfor a; do printf '%s\\n' "$a"; done > "${args}"\n`,
            { mode: 0o755 },
        );
        const run = spawnSync(gsGame, ['headless', 'Perfect', ...more], {
            encoding: 'utf8',
            env: { ...process.env, ...ENV, HOME: h, PATH: `${bin}:${process.env.PATH}` },
        });
        return {
            stderr: run.stderr,
            args: fs.existsSync(args) ? fs.readFileSync(args, 'utf8').trim().split('\n') : [],
        };
    }

    it(
        'headless starts the game itself, or under the program --under names',
        () => {
            const [plain, under, wrong] = [home(), home(), home()];
            try {
                const game = gamescopeArgs(plain).args;
                const at = game.indexOf('--');
                expect(game.slice(at + 1, at + 3)).toEqual(['bash', '-c']);
                /* each argument stays one word */
                const reader = ['node', 'my probe.mjs', 'fifo'];
                expect(gamescopeArgs(under, '--under', ...reader).args).toEqual([
                    ...game.slice(0, at + 1),
                    ...reader,
                    ...game.slice(at + 1).map(a => a.replaceAll(plain, under)),
                ]);
                const refused = gamescopeArgs(wrong, '--unde', 'node');
                expect(refused.stderr).toContain('usage: gs-game headless');
                expect(refused.args).toEqual([]);
            } finally {
                for (const h of [plain, under, wrong])
                    fs.rmSync(h, { recursive: true, force: true });
            }
        },
        STOP_TIMEOUT_MS,
    );

    it(
        "running says whose game runs by the check runner's rule, or that it can't tell",
        () => {
            const h = home();
            const run = () =>
                spawnSync(gsGame, ['running'], {
                    encoding: 'utf8',
                    env: { ...process.env, ...ENV, HOME: h },
                });
            try {
                const without = run();
                expect(without.status).toBe(1);
                expect(without.stderr).toContain("the check runner isn't installed here");
                const lib = path.join(h, 'mabel-runner/lib');
                fs.mkdirSync(lib, { recursive: true });
                fs.copyFileSync(
                    fileURLToPath(new URL('../tools/remote-check-games.mjs', import.meta.url)),
                    path.join(lib, 'remote-check-games.mjs'),
                );
                /* what runs on the machine testing this isn't the test's: only the shape is */
                expect(run().stdout).toMatch(/^player: .+ \| agent: .+\n$/);
            } finally {
                fs.rmSync(h, { recursive: true, force: true });
            }
        },
        STOP_TIMEOUT_MS,
    );
    /* started from a shell that exits, so init reaps it and a killed one leaves no zombie */
    function startOrphan(command: string): number {
        const run = spawnSync('sh', ['-c', `${command} >/dev/null 2>&1 & echo $!`], {
            encoding: 'utf8',
        });
        return Number(run.stdout.trim());
    }
    const alive = (pid: number) => fs.existsSync(`/proc/${pid}`);

    /* A fake RetroArch gs-game knows by its executable: a copy of the system shell under this
     * run's RetroArch name, run through a link named `as` (the name the process gets, as the
     * Dolphin core's "Video thread"), returned as the command that runs it for 60 s. Not a copy
     * of sleep: CI's coreutils (uutils, Ubuntu 26.04) is one binary that picks its tool by name,
     * and a copy named retroarch exited at once. The loop keeps the shell itself alive, not a
     * child. gs-game counts and closes RetroArch machine-wide, so it is told this run's name
     * (GS_GAME_RETROARCH_EXE): a real RetroArch on the machine (another agent's PS1 run,
     * 2026-12-16) or another check's fakes are never counted, nor closed by `quit`. */
    const RETROARCH_EXE = `retroarch-test-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    const ENV = { GS_GAME_RETROARCH_EXE: RETROARCH_EXE };
    function fakeRetroarch(as = RETROARCH_EXE): string {
        const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-ra-'));
        fs.copyFileSync(fs.realpathSync('/bin/sh'), path.join(bin, RETROARCH_EXE));
        fs.chmodSync(path.join(bin, RETROARCH_EXE), 0o755);
        if (as !== RETROARCH_EXE) fs.symlinkSync(RETROARCH_EXE, path.join(bin, as));
        return `"${path.join(bin, as)}" -c 'i=0; while [ $i -lt 60 ]; do sleep 1; i=$((i+1)); done'`;
    }
    const isFakeRetroarch = (pid: number | string) => {
        try {
            return path.basename(fs.readlinkSync(`/proc/${pid}/exe`)) === RETROARCH_EXE;
        } catch {
            return false;
        }
    };
    const commOf = (pid: number | string) => {
        try {
            return fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim();
        } catch {
            return '';
        }
    };
    const childrenOf = (pid: number) =>
        spawnSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' })
            .stdout.split('\n')
            .filter(Boolean);
    /* Waits for what a started process runs to be running: a fork is no exec, and a fixed 0.5 s
     * wasn't enough in a loaded full check (2026-12-16: "nothing runs under the headless
     * gamescope"). Room, not a budget. */
    const STARTED_WITHIN_MS = 20_000;
    function waitUntil(what: string, holds: () => boolean): void {
        const deadline = performance.now() + STARTED_WITHIN_MS;
        while (!holds()) {
            if (performance.now() > deadline) throw new Error(`${what}: not after 20 s`);
            spawnSync('sleep', ['0.05']);
        }
    }
    /* the parent of a process (field 4 of /proc/<pid>/stat, after the name in parentheses) */
    const parentOf = (pid: number | string) => {
        try {
            const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
            return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
        } catch (error) {
            /* Recovered: the process exited between the listing and this read; 0 is no fake's pid. */
            const code = (error as NodeJS.ErrnoException).code;
            if (code !== 'ENOENT' && code !== 'ESRCH') throw error;
            return 0;
        }
    };
    /* every process whose executable has this run's RetroArch name, as gs-game finds them. A fake
     * that forks its `sleep 1` is itself this executable until the child execs (a loaded machine
     * widens that window), so a fake's own forked child isn't a second RetroArch (#103). */
    const retroarchPids = () => {
        const all = fs
            .readdirSync('/proc')
            .filter(d => /^\d+$/.test(d))
            .filter(isFakeRetroarch)
            .map(Number);
        return all.filter(pid => !all.includes(parentOf(pid)));
    };
    /* a failed test leaves its fakes running for their 60 s: none outlives its test */
    afterEach(() => {
        for (const pid of retroarchPids()) {
            try {
                process.kill(pid);
            } catch (error) {
                /* Recovered: it exited by itself since the list was read. */
                if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
            }
        }
    });
    const stop = (h: string, name: string) =>
        spawnSync('bash', [gsGame, 'stop', name], {
            encoding: 'utf8',
            env: { ...process.env, ...ENV, HOME: h },
        });

    it(
        'leaves a recorded pid alone once it is no longer gamescope, and forgets it',
        () => {
            const h = home();
            const other = startOrphan('sleep 60');
            const pidFile = path.join(h, '.cache/mabel/headless/12345.pid');
            fs.writeFileSync(pidFile, String(other));
            try {
                const run = stop(h, 'Perfect');
                expect(run.status).toBe(0);
                expect(run.stdout).toContain("Perfect Dark isn't running headless");
                expect(alive(other)).toBe(true);
                expect(fs.existsSync(pidFile)).toBe(false);
            } finally {
                process.kill(other);
            }
        },
        STOP_TIMEOUT_MS,
    );

    /* #290: a pid reused by another gamescope (the player's session's) is never taken for ours */
    it(
        "leaves a gamescope alone whose start time isn't the one recorded",
        () => {
            const h = home();
            const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-bin-'));
            const fake = path.join(bin, 'gamescope');
            fs.writeFileSync(fake, '#!/bin/sh\nsleep 60 &\nwait\n', { mode: 0o755 });
            const scope = startOrphan(`"${fake}"`);
            try {
                const headless = path.join(h, '.cache/mabel/headless');
                fs.writeFileSync(path.join(headless, '12345.pid'), String(scope));
                fs.writeFileSync(path.join(headless, '12345.start'), '1\n');
                const run = stop(h, 'Perfect');
                expect(run.status).toBe(0);
                expect(run.stdout).toContain("Perfect Dark isn't running headless");
                expect(alive(scope)).toBe(true);
                expect(fs.existsSync(path.join(headless, '12345.start'))).toBe(false);
            } finally {
                process.kill(scope);
            }
        },
        STOP_TIMEOUT_MS,
    );

    /* a running gamescope names itself gamescope-wl: the first run on the PC took two live
     * games for stale pids and left them running (2026-12-14) */
    it.each(['gamescope', 'gamescope-wl'])(
        'stops a recorded gamescope (named %s) and the game under it',
        comm => {
            const h = home();
            const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-bin-'));
            const fake = path.join(bin, comm);
            fs.writeFileSync(fake, '#!/bin/sh\nsleep 60 &\nwait\n', { mode: 0o755 });
            const scope = startOrphan(`"${fake}"`);
            let game = '';
            for (let i = 0; i < 50 && !game; i++) {
                game = spawnSync('pgrep', ['-P', String(scope)], {
                    encoding: 'utf8',
                }).stdout.trim();
                if (!game) spawnSync('sleep', ['0.1']);
            }
            expect(game).not.toBe('');
            fs.writeFileSync(path.join(h, '.cache/mabel/headless/12345.pid'), String(scope));
            const run = stop(h, 'Perfect');
            expect(run.status).toBe(0);
            expect(run.stdout).toContain('stopped Perfect Dark');
            expect(alive(scope)).toBe(false);
            expect(alive(Number(game))).toBe(false);
        },
        STOP_TIMEOUT_MS,
    );

    /* RetroArch's network commands, as the fake headless RetroArch takes them: on a port of its
     * own (GS_GAME_RETROARCH_PORT), so a real RetroArch on the machine, listening on 55355, is
     * never sent this test's SCREENSHOT */
    async function commandPort(): Promise<{ port: number; heard: string[]; close: () => void }> {
        const socket = dgram.createSocket('udp4');
        const heard: string[] = [];
        socket.on('message', msg => heard.push(msg.toString()));
        await new Promise<void>(resolve => socket.bind(0, '127.0.0.1', resolve));
        return { port: socket.address().port, heard, close: () => socket.close() };
    }

    /* review fix: under set -e, find's exit on a folder RetroArch hasn't made yet ended the script
     * with no message */
    it(
        "says it found no screenshot when RetroArch's folder doesn't exist yet",
        async () => {
            const h = home();
            const commands = await commandPort();
            const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-bin-'));
            fs.writeFileSync(
                path.join(bin, 'gamescope'),
                `#!/bin/sh\n${fakeRetroarch()} &\nwait\n`,
                {
                    mode: 0o755,
                },
            );
            const scope = startOrphan(`"${path.join(bin, 'gamescope')}"`);
            const headless = path.join(h, '.cache/mabel/headless');
            fs.writeFileSync(path.join(headless, '12345.pid'), String(scope));
            fs.writeFileSync(path.join(headless, '12345.display'), ':99');
            fs.writeFileSync(path.join(h, 'emulator'), 'retroarch:dolphin 1\n');
            try {
                waitUntil('RetroArch runs under the headless gamescope', () =>
                    childrenOf(scope).some(isFakeRetroarch),
                );
                const sleep = countedSleep(h);
                const run = spawnSync('bash', [gsGame, 'shot', 'Perfect', path.join(h, 's.png')], {
                    encoding: 'utf8',
                    env: {
                        ...process.env,
                        ...ENV,
                        GS_GAME_RETROARCH_PORT: String(commands.port),
                        HOME: h,
                        PATH: sleep.PATH,
                    },
                });
                expect(run.stderr).toContain('no new screenshot under');
                /* the 15 s it says it waited */
                expect(sleep.waits()).toEqual(Array(30).fill('0.5'));
                expect(run.status).toBe(1);
                /* sent while the test was blocked in spawnSync: the datagram waits in the socket */
                await vi.waitFor(() => expect(commands.heard).toEqual(['SCREENSHOT']));
            } finally {
                commands.close();
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    /* a headless game with something running under its gamescope, as gs-game records one; `env`
     * is what gamescope gives it (GAMESCOPE_WAYLAND_DISPLAY) */
    function headlessGame(h: string, env = '', appid = '12345'): number {
        const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-bin-'));
        fs.writeFileSync(path.join(bin, 'gamescope'), `#!/bin/sh\n${env} sleep 60 &\nwait\n`, {
            mode: 0o755,
        });
        const scope = startOrphan(`"${path.join(bin, 'gamescope')}"`);
        const headless = path.join(h, '.cache/mabel/headless');
        fs.writeFileSync(path.join(headless, `${appid}.pid`), String(scope));
        fs.writeFileSync(path.join(headless, `${appid}.display`), ':99');
        waitUntil('the game runs under the headless gamescope', () =>
            childrenOf(scope).some(c => commOf(c) === 'sleep'),
        );
        return scope;
    }
    const gs = (h: string, ...args: string[]) =>
        spawnSync('bash', [gsGame, ...args], {
            encoding: 'utf8',
            env: { ...process.env, ...ENV, HOME: h },
        });

    it(
        "presses in the game's own emulator, on its own headless display",
        () => {
            const h = home();
            headlessGame(h);
            fs.writeFileSync(path.join(h, 'emulator'), 'rpcs3 4242\n');
            try {
                const run = gs(h, 'press', 'Perfect', 'Cross, wait 1s, Circle 0.5s');
                expect(run.status, run.stderr).toBe(0);
                expect(calls(h).at(-1)).toBe(
                    'DISPLAY=:99 drive headless press rpcs3 Cross, wait 1s, Circle 0.5s',
                );
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    it(
        'runs a recipe into a new run folder, its shots through gs-game shot',
        () => {
            const h = home();
            headlessGame(h);
            fs.writeFileSync(path.join(h, 'emulator'), 'retroarch:dolphin 4243\n');
            const recipe = path.join(h, 'boot.steps');
            fs.writeFileSync(recipe, 'wait 1s\nStart\nshot title\n');
            try {
                const run = gs(h, 'recipe', 'Perfect', recipe);
                expect(run.status, run.stderr).toBe(0);
                const folder = /^run folder (.+)$/m.exec(run.stdout)?.[1] ?? '';
                expect(folder).toMatch(
                    new RegExp(`^${h}/\\.local/share/mabel-dev/runs/headless/\\d{8}-\\d{6}-12345$`),
                );
                expect(calls(h).at(-1)).toBe(
                    `DISPLAY=:99 drive headless recipe retroarch:dolphin ${recipe} ${folder} ${gsGame} Perfect`,
                );
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    it(
        "hands a recipe the reader's log it is given, and refuses one that isn't there",
        () => {
            const h = home();
            headlessGame(h);
            fs.writeFileSync(path.join(h, 'emulator'), 'retroarch:dolphin 4243\n');
            const recipe = path.join(h, 'boot.steps');
            fs.writeFileSync(recipe, 'wait until in_stage 9s\n');
            const log = path.join(h, "the reader's log.jsonl");
            try {
                const refused = gs(h, 'recipe', 'Perfect', recipe, log);
                expect(refused.status).toBe(1);
                expect(refused.stderr).toContain(`no reader's log ${log}`);
                fs.writeFileSync(log, '');
                const run = gs(h, 'recipe', 'Perfect', recipe, log);
                expect(run.status, run.stderr).toBe(0);
                expect(calls(h).at(-1)).toMatch(new RegExp(` ${gsGame} Perfect ${log}$`));
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    it(
        'refuses to press in a game with no emulator it knows, or one not running headless',
        () => {
            const h = home();
            const notRunning = gs(h, 'press', 'Perfect', 'Cross');
            expect(notRunning.status).toBe(1);
            expect(notRunning.stderr).toContain("Perfect Dark isn't running headless");
            headlessGame(h);
            try {
                const sleep = countedSleep(h);
                const none = spawnSync('bash', [gsGame, 'press', 'Perfect', 'Cross'], {
                    encoding: 'utf8',
                    env: { ...process.env, ...ENV, HOME: h, PATH: sleep.PATH },
                });
                expect(none.status).toBe(1);
                expect(none.stderr).toContain('no emulator Mabel can press buttons in');
                /* a game just started is given 30 s for its emulator to appear */
                expect(sleep.waits()).toEqual(Array(30).fill('1'));
                expect(calls(h).some(c => c.includes('headless press'))).toBe(false);
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    it.each([
        ['written at once', false],
        ['whose bytes come after its size', true],
    ])(
        'takes an RPCS3 screenshot from the screenshots folder of the config it runs with (%s)',
        (_, late) => {
            const h = home();
            headlessGame(h);
            const profile = path.join(h, 'rpcs3-headless/config');
            const rpcs3 = spawnSync('sh', ['-c', 'sleep 60 >/dev/null 2>&1 & echo $!'], {
                encoding: 'utf8',
                env: { ...process.env, XDG_CONFIG_HOME: profile },
            });
            const rpcs3Pid = Number(rpcs3.stdout.trim());
            fs.writeFileSync(path.join(h, 'emulator'), `rpcs3 ${rpcs3Pid}\n`);
            /* RPCS3's F12, as the xtools container would send it: a new PNG in its screenshots */
            const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-podman-'));
            const shots = path.join(profile, 'rpcs3/screenshots');
            /* a whole PNG: the signature, and the IEND chunk that ends every PNG */
            const whole = path.join(bin, 'whole.png');
            fs.writeFileSync(
                whole,
                Buffer.concat([
                    Buffer.from('89504e470d0a1a0a', 'hex'),
                    Buffer.from('fake image data'),
                    Buffer.from('0000000049454e44ae426082', 'hex'),
                ]),
            );
            /* as RetroArch did (2026-12-14): the file at its full size, its bytes filled in later */
            const write = late
                ? `head -c ${fs.statSync(whole).size} /dev/zero > "${shots}/f12.png"\n(sleep 1.5; cat "${whole}" > "${shots}/f12.png") &\n`
                : `cp "${whole}" "${shots}/f12.png"\n`;
            fs.writeFileSync(path.join(bin, 'podman'), `#!/bin/sh\nmkdir -p "${shots}"\n${write}`, {
                mode: 0o755,
            });
            try {
                const out = path.join(h, 'shot.png');
                const run = spawnSync('bash', [gsGame, 'shot', 'Perfect', out], {
                    encoding: 'utf8',
                    env: {
                        ...process.env,
                        ...ENV,
                        HOME: h,
                        PATH: `${bin}:${process.env.PATH ?? ''}`,
                    },
                });
                expect(run.status, run.stderr).toBe(0);
                expect(fs.readFileSync(out)).toEqual(fs.readFileSync(whole));
                expect(fs.existsSync(path.join(shots, 'f12.png'))).toBe(false);
            } finally {
                process.kill(rpcs3Pid);
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    /* a whole PNG: the signature, then the IEND chunk that ends every PNG */
    const WHOLE_PNG = Buffer.concat([
        Buffer.from('89504e470d0a1a0a', 'hex'),
        Buffer.from('fake image data'),
        Buffer.from('0000000049454e44ae426082', 'hex'),
    ]);
    /* a PATH whose gamescopectl and podman are the given scripts (podman's prints a PNG, as the
     * xtools container's X grab would) */
    function fakeTools(gamescopectl: string): { path: string; log: string } {
        const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-tools-'));
        const log = path.join(bin, 'calls.log');
        fs.writeFileSync(path.join(bin, 'grab.png'), WHOLE_PNG);
        fs.writeFileSync(path.join(bin, 'gamescopectl'), `#!/bin/sh\n${gamescopectl}`, {
            mode: 0o755,
        });
        fs.writeFileSync(
            path.join(bin, 'podman'),
            `#!/bin/sh\necho "podman" >> "${log}"\ncat "${path.join(bin, 'grab.png')}"\n`,
            { mode: 0o755 },
        );
        return { path: `${bin}:${process.env.PATH ?? ''}`, log };
    }

    it(
        "takes a shot through the headless gamescope's own screenshot, on its own socket",
        () => {
            const h = home();
            headlessGame(h, 'GAMESCOPE_WAYLAND_DISPLAY=gamescope-7');
            fs.writeFileSync(path.join(h, 'emulator'), 'xenia 4242\n');
            const tools = fakeTools(
                `echo "$GAMESCOPE_WAYLAND_DISPLAY $XDG_RUNTIME_DIR $*" >> "$(dirname "$0")/calls.log"\ncp "$(dirname "$0")/grab.png" "$2"\n`,
            );
            try {
                const out = path.join(h, 'shot.png');
                const run = spawnSync('bash', [gsGame, 'shot', 'Perfect', out], {
                    encoding: 'utf8',
                    env: { ...process.env, ...ENV, HOME: h, PATH: tools.path },
                });
                expect(run.status, run.stderr).toBe(0);
                expect(fs.readFileSync(out)).toEqual(WHOLE_PNG);
                const [call, ...more] = fs.readFileSync(tools.log, 'utf8').trim().split('\n');
                expect(call).toMatch(
                    new RegExp(
                        `^gamescope-7 /run/user/\\d+ screenshot ${h}/\\.gs-game-shot-\\w{6}\\.png$`,
                    ),
                );
                /* nothing else was asked: no X grab */
                expect(more).toEqual([]);
                expect(fs.readdirSync(h).filter(n => n.startsWith('.gs-game-shot'))).toEqual([]);
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    /* A process under gamescope that exits while gamescope_socket reads the environments made
     * bash print "No such file or directory": its 2> /dev/null came after the < it was meant to
     * quiet. A pgrep that lists a pid already gone, first, stands in for the race. */
    it(
        'says nothing of a process that exits while it looks for the gamescope socket',
        () => {
            const h = home();
            const scope = headlessGame(h, 'GAMESCOPE_WAYLAND_DISPLAY=gamescope-7');
            fs.writeFileSync(path.join(h, 'emulator'), 'xenia 4242\n');
            const tools = fakeTools('cp "$(dirname "$0")/grab.png" "$2"\n');
            const realPgrep = spawnSync('sh', ['-c', 'command -v pgrep'], {
                encoding: 'utf8',
            }).stdout.trim();
            /* a pid past the kernel's pid_max (2^22) is never running */
            const gone = 4_194_305;
            fs.writeFileSync(
                path.join(tools.path.split(':')[0] ?? '', 'pgrep'),
                `#!/bin/sh\n[ "$1 $2" = "-P ${scope}" ] && echo ${gone}\nexec "${realPgrep}" "$@"\n`,
                { mode: 0o755 },
            );
            try {
                const run = spawnSync('bash', [gsGame, 'shot', 'Perfect', path.join(h, 's.png')], {
                    encoding: 'utf8',
                    env: { ...process.env, ...ENV, HOME: h, PATH: tools.path },
                });
                expect(run.status, run.stderr).toBe(0);
                expect(run.stderr).toBe('');
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    it(
        "falls back to the emulator's own way when gamescope's screenshot fails",
        () => {
            const h = home();
            headlessGame(h, 'GAMESCOPE_WAYLAND_DISPLAY=gamescope-7');
            const tools = fakeTools('exit 1\n');
            try {
                const out = path.join(h, 'shot.png');
                const run = spawnSync('bash', [gsGame, 'shot', 'Perfect', out], {
                    encoding: 'utf8',
                    env: { ...process.env, ...ENV, HOME: h, PATH: tools.path },
                });
                expect(run.status, run.stderr).toBe(0);
                expect(run.stderr).toContain("gamescope's screenshot failed");
                /* no emulator known ("none"): the X grab of the largest window */
                expect(fs.readFileSync(tools.log, 'utf8')).toBe('podman\n');
                expect(fs.readFileSync(out)).toEqual(WHOLE_PNG);
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    /* pkill -x retroarch missed RetroArch running the Dolphin core, which names itself "Video
     * thread" (2026-12-14) */
    it(
        'quit with no name closes RetroArch by its executable, and leaves a headless one to stop',
        () => {
            expect(retroarchPids(), "another test's RetroArch is still running").toEqual([]);
            const h = home();
            const launched = startOrphan(fakeRetroarch('Video thread'));
            const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-bin-'));
            fs.writeFileSync(
                path.join(bin, 'gamescope'),
                `#!/bin/sh\n${fakeRetroarch()} &\nwait\n`,
                {
                    mode: 0o755,
                },
            );
            const scope = startOrphan(`"${path.join(bin, 'gamescope')}"`);
            fs.writeFileSync(path.join(h, '.cache/mabel/headless/12345.pid'), String(scope));
            try {
                waitUntil(
                    'both RetroArchs run',
                    () => [launched, ...childrenOf(scope)].filter(isFakeRetroarch).length === 2,
                );
                expect(commOf(launched)).toBe('Video thread');
                const headlessRa = retroarchPids().filter(p => p !== launched);
                expect(headlessRa).toHaveLength(1);
                const run = gs(h, 'quit');
                expect(run.status, run.stderr).toBe(0);
                expect(run.stdout).toContain('closed RetroArch');
                expect(alive(launched)).toBe(false);
                expect(headlessRa.every(alive)).toBe(true);
            } finally {
                if (alive(launched)) process.kill(launched);
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    it('refuses a name that matches more than one shortcut', () => {
        const run = stop(home(), 'a');
        expect(run.status).toBe(1);
        expect(run.stderr).toContain("need exactly one shortcut matching 'a'");
    });

    /* an emulator running headless would write its own card back over an imported save */
    const imports = (h: string) => calls(h).filter(c => c.includes('headless save-import'));
    it(
        'refuses to import a save while its own emulator runs headless, and imports once it stops',
        () => {
            const h = home();
            headlessGame(h);
            fs.writeFileSync(path.join(h, 'emulator'), 'retroarch:dolphin 4243\n');
            try {
                const refused = gs(h, 'save-import', '/home/user/saves/a.gci');
                expect(refused.status).toBe(1);
                expect(refused.stderr).toContain(
                    'retroarch runs headless (app 12345): stop it before importing a save into its profile',
                );
                expect(imports(h)).toEqual([]);
            } finally {
                stop(h, 'Perfect');
            }
            const run = gs(h, 'save-import', '/home/user/saves/a.gci');
            expect(run.status, run.stderr).toBe(0);
            expect(calls(h).at(-1)).toMatch(
                /^DISPLAY=\S* drive headless save-import \/home\/user\/saves\/a\.gci$/,
            );
        },
        STOP_TIMEOUT_MS * 2,
    );

    /* the Demon's Souls agent's import was refused for another agent's Wind Waker run
     * (mabelguide/mabelguide-ps3#1, 2026-12-14) */
    it(
        'imports a save while another emulator runs headless, leaving that run alone',
        () => {
            const h = home();
            const scope = headlessGame(h);
            fs.writeFileSync(path.join(h, 'emulator'), 'rpcs3 4242\n');
            try {
                const run = gs(h, 'save-import', '/home/user/saves/a.gci');
                expect(run.status, run.stderr).toBe(0);
                expect(imports(h)).toHaveLength(1);
                expect(alive(scope)).toBe(true);
                const refused = gs(h, 'save-import', '/home/user/saves/BLES00932-SAVE');
                expect(refused.status).toBe(1);
                expect(refused.stderr).toContain('rpcs3 runs headless (app 12345)');
                expect(imports(h)).toHaveLength(1);
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    /* a game just started headless is in its launch wrapper for a few seconds before the
     * emulator starts */
    it(
        "waits for the emulator of a game started moments ago, and refuses when it is the save's",
        () => {
            const h = home();
            headlessGame(h);
            startOrphan(
                `sh -c 'sleep 2; echo "retroarch:dolphin 4243" > "${path.join(h, 'emulator')}"'`,
            );
            try {
                const refused = gs(h, 'save-import', '/home/user/saves/a.gci');
                expect(refused.status).toBe(1);
                expect(refused.stderr).toContain('retroarch runs headless');
                expect(imports(h)).toEqual([]);
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    /* a PATH whose ps gives a headless game's age (etimes) as 28 s, then 29, then 30 */
    function agingPs(): string {
        const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-ps-'));
        const age = path.join(bin, 'age');
        fs.writeFileSync(
            path.join(bin, 'ps'),
            `#!/bin/sh\nn=$(cat "${age}" 2>/dev/null || echo 28)\necho "$n"\necho $((n + 1)) > "${age}"\n`,
            { mode: 0o755 },
        );
        return `${bin}:${process.env.PATH ?? ''}`;
    }

    it(
        'imports beside a native port once it is 30 s old with no emulator, asking until then',
        () => {
            const h = home();
            headlessGame(h);
            try {
                const run = spawnSync('bash', [gsGame, 'save-import', '/home/user/saves/a.gci'], {
                    encoding: 'utf8',
                    env: { ...process.env, ...ENV, HOME: h, PATH: agingPs() },
                });
                expect(run.status, run.stderr).toBe(0);
                expect(imports(h)).toHaveLength(1);
                /* at 28 s, 29 s and 30 s: no more, no fewer */
                expect(calls(h).filter(c => c.includes('headless emulator'))).toHaveLength(3);
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    /* two agents' runs (mabelguide/mabelguide-ps3#1): the one that matters may be listed second */
    it(
        "refuses for any recorded run of the save's emulator, not only the first it looks at",
        () => {
            const h = home();
            const child = (scope: number) =>
                spawnSync('pgrep', ['-P', String(scope)], { encoding: 'utf8' }).stdout.trim();
            const ps3 = headlessGame(h, '', '12345');
            const gc = headlessGame(h, '', '4041331395');
            fs.writeFileSync(path.join(h, `emulator.${child(ps3)}`), 'rpcs3 4242\n');
            fs.writeFileSync(path.join(h, `emulator.${child(gc)}`), 'retroarch:dolphin 4243\n');
            try {
                const refused = gs(h, 'save-import', '/home/user/saves/a.gci');
                expect(refused.status).toBe(1);
                expect(refused.stderr).toContain('retroarch runs headless (app 4041331395)');
                const xenia = gs(h, 'save-import', '/home/user/saves/534507D4');
                expect(xenia.status, xenia.stderr).toBe(0);
                expect(imports(h)).toEqual([
                    expect.stringMatching(/save-import \/home\/user\/saves\/534507D4$/),
                ]);
            } finally {
                stop(h, 'Perfect');
                stop(h, 'Mario Kart');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    /* drive refuses a tree it can't read (two emulators, a RetroArch outside the profile) */
    it(
        "refuses, saying why, when it can't tell which emulator a headless run is",
        () => {
            const h = home();
            const scope = headlessGame(h);
            fs.writeFileSync(path.join(h, 'emulator-fails'), '');
            try {
                const refused = gs(h, 'save-import', '/home/user/saves/a.gci');
                expect(refused.status).toBe(1);
                expect(refused.stderr).toContain('more than one emulator');
                expect(refused.stderr).toContain(
                    `can't tell which emulator headless gamescope ${scope} runs`,
                );
                expect(imports(h)).toEqual([]);
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );

    it(
        'refuses an Xbox 360 title folder while Xenia runs headless',
        () => {
            const h = home();
            headlessGame(h);
            fs.writeFileSync(path.join(h, 'emulator'), 'xenia 4242\n');
            try {
                const refused = gs(h, 'save-import', '/home/user/saves/534507D4');
                expect(refused.status).toBe(1);
                expect(refused.stderr).toContain('xenia runs headless (app 12345)');
                expect(imports(h)).toEqual([]);
            } finally {
                stop(h, 'Perfect');
            }
        },
        STOP_TIMEOUT_MS * 2,
    );
});

/* ps3-mabel under gs-game headless runs RPCS3 with the headless profile, and only then */
describe('ps3-mabel', () => {
    const wrapper = fileURLToPath(new URL('../deploy/ps3-mabel', import.meta.url));

    function home(profileOutput: string): { h: string; game: string } {
        const h = fs.mkdtempSync(path.join(os.tmpdir(), 'ps3-mabel-'));
        const game = path.join(h, 'game');
        fs.mkdirSync(path.join(game, 'PS3_GAME/USRDIR'), { recursive: true });
        fs.writeFileSync(path.join(game, 'PS3_GAME/USRDIR/EBOOT.BIN'), 'SCE');
        fs.mkdirSync(path.join(h, 'Applications'));
        fs.writeFileSync(
            path.join(h, 'Applications/rpcs3.AppImage'),
            '#!/bin/sh\necho "config=$XDG_CONFIG_HOME cache=$XDG_CACHE_HOME args=$*" > "$HOME/rpcs3.ran"\n',
            { mode: 0o755 },
        );
        fs.mkdirSync(path.join(h, '.local/bin'), { recursive: true });
        fs.writeFileSync(
            path.join(h, '.local/bin/mabel'),
            [
                '#!/bin/sh',
                'if [ "$1 $2 $3 $4" = "drive headless profile rpcs3" ]; then',
                `  printf '%s' '${profileOutput}'; exit 0`,
                'fi',
                'if [ "$1 $2" = "run --" ]; then shift 2; exec "$@"; fi',
                'exit 9',
                '',
            ].join('\n'),
            { mode: 0o755 },
        );
        fs.mkdirSync(path.join(h, '.local/share/mabel'), { recursive: true });
        return { h, game };
    }
    const run = (h: string, game: string, env: Record<string, string>) =>
        spawnSync('bash', [wrapper, game], {
            encoding: 'utf8',
            env: { ...process.env, HOME: h, XDG_CONFIG_HOME: '/home/user/.config', ...env },
        });

    it("runs RPCS3 with the headless profile's folders under MABEL_HEADLESS", () => {
        const { h, game } = home(
            'XDG_CONFIG_HOME=/p/config\nXDG_CACHE_HOME=/p/cache\nPATH=/evil\n',
        );
        const r = run(h, game, { MABEL_HEADLESS: '1' });
        expect(r.status, r.stderr).toBe(0);
        expect(fs.readFileSync(path.join(h, 'rpcs3.ran'), 'utf8')).toBe(
            `config=/p/config cache=/p/cache args=--no-gui ${game}/PS3_GAME/USRDIR/EBOOT.BIN\n`,
        );
    });

    it('refuses to start RPCS3 when the profile names no folders', () => {
        const { h, game } = home('');
        const r = run(h, game, { MABEL_HEADLESS: '1', XDG_CACHE_HOME: '/home/user/.cache' });
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('the headless profile named no folders');
        expect(fs.existsSync(path.join(h, 'rpcs3.ran'))).toBe(false);
    });

    it("leaves the player's own launch on the player's folders", () => {
        const { h, game } = home('XDG_CONFIG_HOME=/p/config\nXDG_CACHE_HOME=/p/cache\n');
        const r = run(h, game, { XDG_CACHE_HOME: '/home/user/.cache' });
        expect(r.status, r.stderr).toBe(0);
        expect(fs.readFileSync(path.join(h, 'rpcs3.ran'), 'utf8')).toContain(
            'config=/home/user/.config cache=/home/user/.cache ',
        );
    });
});

/* xbox360-mabel runs Xenia under its own subreaper (Wine's double fork would take Xenia out
 * from under the wrapper), and from the headless profile only under MABEL_HEADLESS */
describe('xbox360-mabel', () => {
    const wrapper = fileURLToPath(new URL('../deploy/xbox360-mabel', import.meta.url));

    /* a home with EmuDeck's settings and Xenia launcher, Proton, mabel and gamescopereaper,
     * each fake recording how it was run */
    function home(): { h: string; iso: string; bin: string } {
        const h = fs.mkdtempSync(path.join(os.tmpdir(), 'xbox360-mabel-'));
        const iso = path.join(h, 'game.iso');
        fs.writeFileSync(iso, 'disc');
        const write = (rel: string, text: string) => {
            fs.mkdirSync(path.dirname(path.join(h, rel)), { recursive: true });
            fs.writeFileSync(path.join(h, rel), text, { mode: 0o755 });
        };
        write(
            '.config/EmuDeck/settings.sh',
            'romsPath="$HOME"/Emulation/roms\ntoolsPath="$HOME"/Emulation/tools\necho noise\n',
        );
        write(
            'Emulation/tools/launchers/xenia.sh',
            '#!/bin/sh\necho "xenia.sh $*" >> "$HOME/ran.log"\n',
        );
        write(
            '.local/share/Steam/steamapps/common/Proton - Experimental/proton',
            '#!/bin/sh\necho "proton prefix=$STEAM_COMPAT_DATA_PATH $*" >> "$HOME/ran.log"\n',
        );
        write(
            '.local/bin/mabel',
            [
                '#!/bin/sh',
                'if [ "$1 $2 $3 $4" = "drive headless profile xenia" ]; then',
                '  echo "profile from $5" >> "$HOME/ran.log"; echo "$HOME/xenia-headless"; exit 0',
                'fi',
                'if [ "$1 $2" = "run --" ]; then shift 2; echo "run under $1" >> "$HOME/ran.log"; shift 2; exec "$@"; fi',
                'exit 9',
                '',
            ].join('\n'),
        );
        fs.mkdirSync(path.join(h, '.local/share/mabel'), { recursive: true });
        const bin = path.join(h, 'bin');
        write('bin/gamescopereaper', '#!/bin/sh\nexit 0\n');
        return { h, iso, bin };
    }
    const run = (h: string, iso: string, bin: string, env: Record<string, string> = {}) =>
        spawnSync('bash', [wrapper, iso], {
            encoding: 'utf8',
            env: { ...process.env, HOME: h, PATH: `${bin}:${process.env.PATH ?? ''}`, ...env },
        });
    const ran = (h: string) => fs.readFileSync(path.join(h, 'ran.log'), 'utf8').trim().split('\n');

    it("runs the player's EmuDeck launcher under gamescopereaper, inside the wrapper", () => {
        const { h, iso, bin } = home();
        const r = run(h, iso, bin);
        expect(r.status, r.stderr).toBe(0);
        expect(ran(h)).toEqual([`run under ${bin}/gamescopereaper`, `xenia.sh ${iso}`]);
    });

    it("runs the headless profile's own Xenia in its own prefix, recording the disclaimer once", () => {
        const { h, iso, bin } = home();
        const profile = path.join(h, 'xenia-headless');
        const r = run(h, iso, bin, { MABEL_HEADLESS: '1' });
        expect(r.status, r.stderr).toBe(0);
        expect(ran(h)).toEqual([
            `profile from ${h}/Emulation/roms/xbox360`,
            `proton prefix=${profile}/pfx run reg add HKCU\\Software\\Xenia /v XEFLAGS /t REG_QWORD /d 1 /f`,
            `run under ${bin}/gamescopereaper`,
            `proton prefix=${profile}/pfx waitforexitandrun ${profile}/xenia_canary.exe ${iso}`,
        ]);
        /* a prefix that has it is left alone */
        fs.mkdirSync(path.join(profile, 'pfx/pfx'), { recursive: true });
        fs.writeFileSync(path.join(profile, 'pfx/pfx/user.reg'), '"XEFLAGS"=hex(b):01\n');
        fs.rmSync(path.join(h, 'ran.log'));
        expect(run(h, iso, bin, { MABEL_HEADLESS: '1' }).status).toBe(0);
        expect(ran(h).some(l => l.includes('reg add'))).toBe(false);
    });

    it('refuses to start Xenia where Mabel could not read it: no gamescopereaper', () => {
        const { h, iso, bin } = home();
        fs.rmSync(path.join(bin, 'gamescopereaper'));
        /* only the tools the wrapper runs before it looks, so a machine with gamescope (the PC)
         * can't hand it the real one */
        const bash = spawnSync('bash', ['-c', 'command -v bash'], {
            encoding: 'utf8',
        }).stdout.trim();
        fs.symlinkSync(bash, path.join(bin, 'bash'));
        const r = spawnSync(bash, [wrapper, iso], {
            encoding: 'utf8',
            env: { ...process.env, HOME: h, PATH: bin },
        });
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('no gamescopereaper');
        expect(fs.existsSync(path.join(h, 'ran.log'))).toBe(false);
    });

    it('runs the launcher as it is when the wrapper already runs it', () => {
        const { h, iso, bin } = home();
        const r = run(h, iso, bin, { MABEL_WRAPPED: '1' });
        expect(r.status, r.stderr).toBe(0);
        expect(ran(h)).toEqual([`xenia.sh ${iso}`]);
    });

    it('refuses a disc that is not there, and an EmuDeck that names no folders', () => {
        const { h, iso, bin } = home();
        expect(run(h, path.join(h, 'gone.iso'), bin).stderr).toContain('no disc image at');
        fs.writeFileSync(path.join(h, '.config/EmuDeck/settings.sh'), 'romsPath=""\n');
        const r = run(h, iso, bin);
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('name no romsPath or toolsPath');
    });
});
