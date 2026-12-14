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
        expect(shortcutGameId(0xf0e1d2c3)).toBe(
            ((BigInt(0xf0e1d2c3) << 32n) | 0x02000000n).toString(),
        );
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
        for (const name of [
            'gs-game',
            'n64-gameslate',
            'ps1-gameslate',
            'ngc-gameslate',
            'dreamcast-gameslate',
            'ps3-gameslate',
        ]) {
            const file = fileURLToPath(new URL(`../deploy/${name}`, import.meta.url));
            const run = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
            expect(run.stderr, name).toBe('');
            expect(run.status, name).toBe(0);
        }
    });
});
