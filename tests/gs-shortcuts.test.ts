import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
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
    ['str', 'Exe', '"/home/user/.local/bin/n64-gameslate"'],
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
                exe: '"/home/user/.local/bin/n64-gameslate"',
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
            command: `"/home/user/.local/bin/n64-gameslate" ${ROM}`,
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

describe('deploy scripts', () => {
    it('gs-game and the launch wrappers parse as bash', () => {
        const deploy = fileURLToPath(new URL('../deploy/', import.meta.url));
        const wrappers = fs.readdirSync(deploy).filter(n => n.endsWith('-gameslate'));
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
        const node = path.join(root, '.local/share/gameslate/node/bin');
        fs.mkdirSync(node, { recursive: true });
        fs.symlinkSync(process.execPath, path.join(node, 'node'));
        fs.mkdirSync(path.join(root, '.cache/gameslate/headless'), { recursive: true });
        return root;
    }
    /* started from a shell that exits, so init reaps it and a killed one leaves no zombie */
    function startOrphan(command: string): number {
        const run = spawnSync('sh', ['-c', `${command} >/dev/null 2>&1 & echo $!`], {
            encoding: 'utf8',
        });
        return Number(run.stdout.trim());
    }
    const alive = (pid: number) => fs.existsSync(`/proc/${pid}`);
    const stop = (h: string, name: string) =>
        spawnSync('bash', [gsGame, 'stop', name], {
            encoding: 'utf8',
            env: { ...process.env, HOME: h },
        });

    it(
        'leaves a recorded pid alone once it is no longer gamescope, and forgets it',
        () => {
            const h = home();
            const other = startOrphan('sleep 60');
            const pidFile = path.join(h, '.cache/gameslate/headless/12345.pid');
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
            fs.writeFileSync(path.join(h, '.cache/gameslate/headless/12345.pid'), String(scope));
            const run = stop(h, 'Perfect');
            expect(run.status).toBe(0);
            expect(run.stdout).toContain('stopped Perfect Dark');
            expect(alive(scope)).toBe(false);
            expect(alive(Number(game))).toBe(false);
        },
        STOP_TIMEOUT_MS,
    );

    /* review fix: under set -e, find's exit on a folder RetroArch hasn't made yet ended the script
     * with no message */
    it(
        "says it found no screenshot when RetroArch's folder doesn't exist yet",
        () => {
            const h = home();
            const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-bin-'));
            const retroarch = path.join(bin, 'retroarch');
            fs.writeFileSync(retroarch, '#!/bin/sh\nsleep 60\n', { mode: 0o755 });
            fs.writeFileSync(path.join(bin, 'gamescope'), `#!/bin/sh\n"${retroarch}" &\nwait\n`, {
                mode: 0o755,
            });
            const scope = startOrphan(`"${path.join(bin, 'gamescope')}"`);
            const headless = path.join(h, '.cache/gameslate/headless');
            fs.writeFileSync(path.join(headless, '12345.pid'), String(scope));
            fs.writeFileSync(path.join(headless, '12345.display'), ':99');
            try {
                spawnSync('sleep', ['0.5']);
                const run = spawnSync('bash', [gsGame, 'shot', 'Perfect', path.join(h, 's.png')], {
                    encoding: 'utf8',
                    env: { ...process.env, HOME: h },
                });
                expect(run.stderr).toContain('no new screenshot under');
                expect(run.status).toBe(1);
            } finally {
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
});
