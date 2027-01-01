import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../deploy/gs-shortcuts.mjs';

/*
 * Games of ours that Steam has no shortcut for: ~/.local/share/mabel-dev/headless-games.json, read
 * beside Steam's list by gs-shortcuts.mjs, so `gs-game headless` can start them with no Steam
 * restart (docs/emulator-driving.md, "A game with no Steam shortcut").
 */
const gsGame = fileURLToPath(new URL('../deploy/gs-game', import.meta.url));
const TIMEOUT_MS = 30_000; /* room for a loaded machine; not a budget */

const OURS = {
    appId: 901,
    name: 'Moon Cavern headless',
    exe: '/home/user/.local/bin/ps1-mabel',
    startDir: '/home/user',
    launchOptions: '"/home/user/discs/Moon Cavern.cue"',
};

const homes: string[] = [];
afterEach(() => {
    for (const h of homes.splice(0)) fs.rmSync(h, { recursive: true, force: true });
});

function emptyHome(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-headless-games-'));
    homes.push(root);
    return root;
}

/* Steam's shortcuts.vdf holding one shortcut: "Perfect Dark", app id 12345 */
function writeSteamList(root: string): void {
    const config = path.join(root, '.local/share/Steam/userdata/42/config');
    fs.mkdirSync(config, { recursive: true });
    const appId = Buffer.alloc(4);
    appId.writeUInt32LE(12345);
    fs.writeFileSync(
        path.join(config, 'shortcuts.vdf'),
        Buffer.concat([
            Buffer.from('\x00shortcuts\x00\x000\x00\x02appid\x00', 'latin1'),
            appId,
            Buffer.from(
                '\x01AppName\x00Perfect Dark\x00\x01Exe\x00/home/user/pd.x86_64\x00\x01StartDir\x00/home/user\x00',
                'latin1',
            ),
            Buffer.from([0x08, 0x08, 0x08]),
        ]),
    );
}

function writeOurs(root: string, content: unknown): string {
    const file = path.join(root, '.local/share/mabel-dev/headless-games.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
    return file;
}

describe('gs-shortcuts: games of ours that Steam does not know', () => {
    it("lists them after Steam's, marked in place of a Steam game id, and gives their command", () => {
        const h = emptyHome();
        writeSteamList(h);
        const steamOnly = runCli(['list'], h);
        expect(steamOnly).toMatch(/^12345\tPerfect Dark\t\d+\n$/);
        writeOurs(h, [OURS]);
        expect(runCli(['list'], h)).toBe(`${steamOnly}901\tMoon Cavern headless\theadless-only\n`);
        expect(runCli(['command', '901'], h)).toBe(
            '/home/user\n"/home/user/.local/bin/ps1-mabel" "/home/user/discs/Moon Cavern.cue"\n',
        );
        expect(runCli(['command', '12345'], h)).toBe('/home/user\n"/home/user/pd.x86_64"\n');
    });

    it("works with no list of Steam's, and still says so when neither is there", () => {
        const h = emptyHome();
        expect(() => runCli(['list'], h)).toThrow(/no shortcuts\.vdf under .*userdata/);
        writeOurs(h, [OURS]);
        expect(runCli(['list'], h)).toBe('901\tMoon Cavern headless\theadless-only\n');
    });

    it.each([
        ['not JSON', '[{', /JSON/],
        ['not a list', { games: [] }, /isn't a list/],
        ['an entry that is no object', [OURS, null], /entry 2 isn't an object/],
        ['a list for an entry', [[]], /entry 1 isn't an object/],
        ['a missing key', [{ ...OURS, startDir: undefined }], /entry 1.*startDir/],
        ['a key it does not know', [{ ...OURS, launchoptions: '' }], /entry 1.*launchoptions/],
        ['an app id as text', [{ ...OURS, appId: '901' }], /entry 1.*appId/],
        ['an app id of 0', [{ ...OURS, appId: 0 }], /entry 1.*appId/],
        ['an app id past 32 bits', [{ ...OURS, appId: 2 ** 32 }], /entry 1.*appId/],
        ['a fraction for an app id', [{ ...OURS, appId: 1.5 }], /entry 1.*appId/],
        ['an empty name', [{ ...OURS, name: ' ' }], /entry 1.*name/],
        ['a name with a tab', [{ ...OURS, name: 'Moon\tCavern' }], /entry 1.*name/],
        ['a name over two lines', [{ ...OURS, name: 'Moon\nCavern' }], /entry 1.*name/],
        ['a program with no full path', [{ ...OURS, exe: '~/ps1-mabel' }], /entry 1.*exe/],
        ['a start folder with no full path', [{ ...OURS, startDir: 'discs' }], /1.*startDir/],
        ['launch options that are no text', [{ ...OURS, launchOptions: [] }], /1.*launchOptions/],
        ['one app id twice', [OURS, { ...OURS, name: 'Other' }], /901.*twice/],
        ['one name twice', [OURS, { ...OURS, appId: 902 }], /Moon Cavern headless.*twice/],
    ])('refuses a broken file, naming it and what is wrong: %s', (_what, content, reason) => {
        const h = emptyHome();
        writeSteamList(h);
        const file = writeOurs(h, content);
        expect(() => runCli(['list'], h)).toThrow(reason);
        expect(() => runCli(['list'], h)).toThrow(file);
    });

    it("refuses an app id or a name that is in Steam's list too, saying which", () => {
        const h = emptyHome();
        writeSteamList(h);
        writeOurs(h, [{ ...OURS, appId: 12345 }]);
        expect(() => runCli(['list'], h)).toThrow(/app id 12345 .*Steam's list/);
        /* gs-game matches names in any case */
        writeOurs(h, [{ ...OURS, name: 'perfect dark' }]);
        expect(() => runCli(['command', '901'], h)).toThrow(/"perfect dark" .*Steam's list/);
    });
});

describe('gs-game: games of ours that Steam does not know', () => {
    /* a home with both lists, Mabel's node and CLI, and a steam and a gamescope that write down
     * that they were called; the gamescope with its arguments and MABEL_HEADLESS */
    function gsHome() {
        const h = emptyHome();
        writeSteamList(h);
        writeOurs(h, [{ ...OURS, startDir: h }]);
        const node = path.join(h, '.local/share/mabel/node/bin');
        fs.mkdirSync(node, { recursive: true });
        fs.symlinkSync(process.execPath, path.join(node, 'node'));
        const bin = path.join(h, 'fake-bin');
        const profile = path.join(h, 'headless-profile');
        const cli = path.join(h, '.local/bin/mabel');
        for (const dir of [bin, profile, path.dirname(cli)]) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(cli, `#!/bin/sh\necho "${profile}"\n`, { mode: 0o755 });
        fs.writeFileSync(path.join(bin, 'steam'), `#!/bin/sh\necho "$*" > "${h}/steam-ran"\n`, {
            mode: 0o755,
        });
        fs.writeFileSync(
            path.join(bin, 'gamescope'),
            [
                '#!/bin/sh',
                `printf '%s\\n' "$MABEL_HEADLESS" "\${PATH%%:*}" "$@" > "${h}/gamescope-ran"`,
                '',
            ].join('\n'),
            { mode: 0o755 },
        );
        const run = (...args: string[]) =>
            spawnSync('bash', [gsGame, ...args], {
                encoding: 'utf8',
                env: { ...process.env, HOME: h, PATH: `${bin}:${process.env.PATH}` },
            });
        return { h, run, profile };
    }

    it(
        'launch refuses one, saying to use headless, and starts nothing',
        () => {
            const { h, run } = gsHome();
            const refused = run('launch', 'moon');
            expect(refused.status).toBe(1);
            expect(refused.stderr).toContain(
                "Moon Cavern headless isn't in Steam's list, so Steam can't start it: use gs-game headless",
            );
            expect(refused.stdout).toBe('');
            expect(fs.existsSync(path.join(h, 'steam-ran'))).toBe(false);
        },
        TIMEOUT_MS,
    );

    it(
        "headless starts one as it does a shortcut: its own command, under the agents' profile",
        () => {
            const { h, run, profile } = gsHome();
            run('headless', 'moon');
            const [headless, firstOnPath, ...args] = fs
                .readFileSync(path.join(h, 'gamescope-ran'), 'utf8')
                .trim()
                .split('\n');
            expect(headless).toBe('1');
            expect(firstOnPath).toBe(profile);
            expect(args.slice(0, 2)).toEqual(['--backend', 'headless']);
            expect(args.slice(args.indexOf('--'))).toEqual([
                '--',
                'bash',
                '-c',
                '"/home/user/.local/bin/ps1-mabel" "/home/user/discs/Moon Cavern.cue"',
            ]);
        },
        TIMEOUT_MS,
    );

    it(
        'prints its whole usage, and no code, when called with no command',
        () => {
            const usage = gsHome().run();
            expect(usage.status).toBe(1);
            expect(usage.stdout).toContain('gs-game list');
            expect(usage.stdout).toContain('gs-game save-import');
            expect(usage.stdout.split('\n').filter(l => l !== '' && !l.startsWith('#'))).toEqual(
                [],
            );
        },
        TIMEOUT_MS,
    );

    it(
        'list marks them, and stop and quit know them by name',
        () => {
            const { run } = gsHome();
            expect(run('list').stdout).toContain('901\tMoon Cavern headless\theadless-only\n');
            expect(run('stop', 'moon').stdout).toContain(
                "Moon Cavern headless isn't running headless",
            );
            expect(run('quit', 'moon').stdout).toContain("Moon Cavern headless isn't running");
        },
        TIMEOUT_MS,
    );
});
