import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PRODUCT_NAME } from '../packages/daemon/src/brand.js';

/*
 * GameSlate's entry in Steam (docs/specs/steam-entry.md): deploy/gs-steam-entry, run with a scratch
 * HOME and stand-ins for systemctl, ss and the browsers. Steam's own file is steam-entry-steam.test.ts.
 */

const SCRIPT = fileURLToPath(new URL('../deploy/gs-steam-entry', import.meta.url));
const OLD_SCRIPT = fileURLToPath(new URL('../deploy/gs-reset-pairing', import.meta.url));

const DAEMON_PID = 4242;
let root = '';
const home = () => path.join(root, 'home');
const shortcuts = () => path.join(home(), '.local/share/chimera/shortcuts');
const entryFile = () => path.join(shortcuts(), 'chimera.gameslate-app.yaml');
const oldFile = () => path.join(shortcuts(), 'chimera.gameslate.yaml');
const profile = () => path.join(home(), '.local/share/gameslate/steam-browser');
const said = (name: string) => fs.readFileSync(path.join(root, name), 'utf8');
const wasRun = (name: string) => fs.existsSync(path.join(root, name));

interface Pc {
    environment?: string;
    mainPid?: number;
    /** what ss lists on the port */
    listeners?: string;
    miniBrowser?: boolean;
    epiphany?: boolean;
    /** the folders under /usr that hold a MiniBrowser of their own, in place of the one stand-in */
    miniBrowsersIn?: string[];
    os?: string;
    /** the command that fails, as a PC without it would */
    failing?: 'systemctl' | 'ss';
}
const listenedBy = (pid: number) =>
    `LISTEN 0 511 [::1]:4399 [::]:* users:(("node",pid=${pid},fd=22))`;

function run(args: string[], pc: Pc = {}, homeDir = home()) {
    const bin = path.join(root, 'bin');
    fs.rmSync(bin, { recursive: true, force: true });
    fs.mkdirSync(bin);
    const fake = (name: string, body: string) =>
        fs.writeFileSync(
            path.join(bin, name),
            `#!/bin/sh\n${pc.failing === name ? 'exit 1' : body}\n`,
            { mode: 0o755 },
        );
    fake(
        'systemctl',
        `case "$*" in
  *Environment*) echo "${pc.environment ?? 'GAMESLATE_PORT=4399 GAMESLATE_NETWORK_ACCESS=always'}" ;;
  *MainPID*) echo ${pc.mainPid ?? DAEMON_PID} ;;
  *) exit 1 ;;
esac`,
    );
    fake('ss', `echo '${pc.listeners ?? listenedBy(DAEMON_PID)}'`);
    /* each says its arguments, its folders and whether it is the process Steam started */
    const browser = (name: string) =>
        fake(
            name,
            `printf '%s\\n' "$@" > "${root}/${name}-args"
printf '%s\\n' "$XDG_DATA_HOME" "$XDG_CACHE_HOME" "$XDG_CONFIG_HOME" "$GSETTINGS_BACKEND" > "${root}/${name}-env"
echo $$ > "${root}/${name}-pid"`,
        );
    if (pc.miniBrowser !== false) browser('MiniBrowser');
    if (pc.epiphany !== false) browser('epiphany');
    const usr = path.join(root, 'usr');
    fs.rmSync(usr, { recursive: true, force: true });
    for (const folder of pc.miniBrowsersIn ?? []) {
        fs.mkdirSync(path.join(usr, folder), { recursive: true });
        fs.writeFileSync(
            path.join(usr, folder, 'MiniBrowser'),
            `#!/bin/sh\necho "$0" > "${root}/ran"\n`,
            { mode: 0o755 },
        );
    }
    const browserPlace: Record<string, string> =
        pc.miniBrowsersIn === undefined
            ? { GS_STEAM_MINIBROWSER: path.join(bin, 'MiniBrowser') }
            : { GS_STEAM_USR: usr };
    const release = path.join(root, 'os-release');
    fs.writeFileSync(release, `NAME=x\nID=${pc.os ?? 'chimeraos'}\n`);
    return spawnSync('bash', [SCRIPT, ...args], {
        encoding: 'utf8',
        env: {
            PATH: `${bin}:${process.env.PATH ?? ''}`,
            HOME: homeDir,
            ...browserPlace,
            GS_STEAM_EPIPHANY: path.join(bin, 'epiphany'),
            GS_STEAM_OS_RELEASE: release,
            GS_STEAM_TTY: path.join(root, 'tty'),
        },
    });
}

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-steam-entry-'));
    fs.mkdirSync(home());
    const node = path.join(home(), '.local/share/gameslate/node/bin');
    fs.mkdirSync(node, { recursive: true });
    fs.symlinkSync(process.execPath, path.join(node, 'node'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const bareEntry = () => ({
    name: PRODUCT_NAME,
    cmd: `"${SCRIPT}"`,
    dir: home(),
    hidden: false,
});
const picture = (kind: string) => path.join(home(), `.local/share/gameslate/web/steam/${kind}.png`);
const entry = () => ({ ...bareEntry(), icon: picture('icon') });
/* as the installs before this one wrote it */
const oldEntry = () => ({
    name: 'Reset GameSlate pairing',
    cmd: `"${home()}/.local/bin/gs-reset-pairing"`,
    dir: home(),
    hidden: false,
});
const writeOld = () => {
    fs.mkdirSync(shortcuts(), { recursive: true });
    const { name, cmd, dir } = oldEntry();
    fs.writeFileSync(
        oldFile(),
        `- name: ${name}\n  cmd: '${cmd}'\n  dir: '${dir}'\n  hidden: false\n`,
    );
};
const read = (file: string): unknown => parse(fs.readFileSync(file, 'utf8'));

describe("ChimeraOS's entry", () => {
    it('STEAMENTRY-01, 23: `shortcut add` writes the entry with its icon and no other picture, named by the product, and marks the old one deleted', () => {
        writeOld();
        const added = run(['shortcut', 'add']);
        expect(added.stderr).toBe('');
        expect(added.status).toBe(0);
        expect(read(entryFile())).toEqual([entry()]);
        /* ChimeraOS knows a shortcut by its cmd and name: both as they were */
        expect(read(oldFile())).toEqual([{ ...oldEntry(), deleted: true }]);
    });

    it('STEAMENTRY-01: run twice, the files are the same; no file is made for an old entry never there', () => {
        run(['shortcut', 'add']);
        const once = fs.readFileSync(entryFile(), 'utf8');
        expect(run(['shortcut', 'add']).status).toBe(0);
        expect(fs.readFileSync(entryFile(), 'utf8')).toBe(once);
        expect(fs.readdirSync(shortcuts())).toEqual(['chimera.gameslate-app.yaml']);
    });

    it('STEAMENTRY-01, 23: `shortcut remove` marks both deleted, naming no picture, and leaves every other file alone', () => {
        writeOld();
        const other = path.join(shortcuts(), 'chimera.native.yaml');
        fs.writeFileSync(other, '- name: a game\n');
        run(['shortcut', 'add']);
        expect(run(['shortcut', 'remove']).status).toBe(0);
        expect(read(entryFile())).toEqual([{ ...bareEntry(), deleted: true }]);
        expect(read(oldFile())).toEqual([{ ...oldEntry(), deleted: true }]);
        expect(fs.readFileSync(other, 'utf8')).toBe('- name: a game\n');
    });

    it('STEAMENTRY-01: the old command can no longer add its own entry beside this one', () => {
        const again = spawnSync('bash', [OLD_SCRIPT, 'shortcut', 'add'], {
            encoding: 'utf8',
            env: { PATH: process.env.PATH ?? '', HOME: home() },
        });
        expect(again.status).toBe(2);
        expect(fs.existsSync(oldFile())).toBe(false);
    });

    it('STEAMENTRY-01: the install and the deploy bring it and add it, the old command with it, and add no old entry', () => {
        const readRepo = (file: string) =>
            fs.readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8');
        const install = readRepo('deploy/install-chimeraos.sh');
        const deploy = readRepo('tools/deploy-chimeraos.mjs');
        for (const name of ['gs-steam-entry', 'gs-steam-entry.mjs', 'gs-reset-pairing']) {
            expect(install).toContain(`"$ROOT_DIR/deploy/${name}"`);
            expect(deploy).toContain(`'${name}',`);
        }
        expect(install).toContain('\n"$HOME/.local/bin/gs-steam-entry" shortcut add');
        expect(deploy).toContain('~/.local/bin/gs-steam-entry shortcut add');
        expect(install + deploy).not.toContain('gs-reset-pairing shortcut add');
    });

    it('STEAMENTRY-23: the pictures are in the web folder, which the install, the deploy and every release bring first', () => {
        const readRepo = (file: string) =>
            fs.readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8');
        const comesFirst = (text: string, first: string, then: string) => {
            expect(text).toContain(first);
            expect(text.indexOf(first)).toBeLessThan(text.indexOf(then));
        };
        const added = 'gs-steam-entry" shortcut add';
        comesFirst(readRepo('deploy/install-chimeraos.sh'), 'packages/web/dist/"*', added);
        comesFirst(
            readRepo('tools/deploy-chimeraos.mjs'),
            "path.join(repoRoot, 'packages/web/dist')",
            'gs-steam-entry shortcut add',
        );
        expect(readRepo('deploy/linux/install-release.sh')).toContain(
            'PROGRAM_FOLDERS="web plugins"',
        );
        expect(readRepo('tools/package-release.mjs')).toContain("['packages/web/dist', 'web']");
    });

    it('STEAMENTRY-01: a home folder with a quote in it is refused, nothing written', () => {
        const quoted = path.join(root, "o'home");
        fs.mkdirSync(quoted);
        const refused = run(['shortcut', 'add'], {}, quoted);
        expect(refused.status).toBe(1);
        expect(fs.readdirSync(quoted)).toEqual([]);
    });
});

describe('what the entry opens', () => {
    it("STEAMENTRY-02: the app at Settings on the unit's port, full screen in MiniBrowser, as the process Steam started", () => {
        const opened = run([]);
        expect(opened.stderr).toBe('');
        expect(opened.status).toBe(0);
        expect(said('MiniBrowser-args')).toBe(
            '--full-screen\nhttp://localhost:4399/?steam#settings\n',
        );
        expect(Number(said('MiniBrowser-pid'))).toBe(opened.pid);
        expect(wasRun('epiphany-args')).toBe(false);
    });

    it("STEAMENTRY-02: its storage is kept in a folder only this user can open, not the player's own browser's", () => {
        run([]);
        expect(said('MiniBrowser-env').split('\n').slice(0, 2)).toEqual([
            path.join(profile(), 'data'),
            path.join(profile(), 'cache'),
        ]);
        expect(fs.statSync(profile()).mode & 0o777).toBe(0o700);
        /* one opened up by hand is closed again at the next start */
        fs.chmodSync(profile(), 0o755);
        run([]);
        expect(fs.statSync(profile()).mode & 0o777).toBe(0o700);
    });

    /* where Arch, Fedora and Ubuntu's packages put it (their file lists, 2026-12-29) */
    it.each([
        'lib/webkitgtk-6.0',
        'libexec/webkitgtk-6.0',
        'lib/x86_64-linux-gnu/webkitgtk-6.0',
        'lib/webkit2gtk-4.1',
        'libexec/webkit2gtk-4.1',
        'lib/x86_64-linux-gnu/webkit2gtk-4.1',
    ])('STEAMENTRY-02, 08: MiniBrowser is found in /usr/%s, with nothing on the PATH', folder => {
        const pc = { miniBrowser: false, epiphany: false, miniBrowsersIn: [folder] };
        expect(run([], pc).stderr).toBe('');
        expect(said('ran')).toBe(`${root}/usr/${folder}/MiniBrowser\n`);
    });

    it('STEAMENTRY-02: the newer WebKitGTK goes first, wherever each is', () => {
        const miniBrowsersIn = ['lib/webkit2gtk-4.1', 'libexec/webkitgtk-6.0'];
        run([], { miniBrowser: false, miniBrowsersIn });
        expect(said('ran')).toContain('/webkitgtk-6.0/');
    });

    it('STEAMENTRY-02: with no MiniBrowser, GNOME Web with its own kept profile, no first-run question and no old tabs', () => {
        const session = path.join(profile(), 'web-profile/session_state.xml');
        fs.mkdirSync(path.dirname(session), { recursive: true });
        fs.writeFileSync(session, '<session/>');
        const opened = run([], { miniBrowser: false });
        expect(opened.status).toBe(0);
        expect(said('epiphany-args').trim().split('\n')).toEqual([
            '--private-instance',
            `--profile=${path.join(profile(), 'web-profile')}`,
            'http://localhost:4399/?steam#settings',
        ]);
        const config = path.join(profile(), 'web-config');
        expect(said('epiphany-env').split('\n').slice(2, 4)).toEqual([config, 'keyfile']);
        expect(fs.readFileSync(path.join(config, 'glib-2.0/settings/keyfile'), 'utf8')).toBe(
            '[org/gnome/epiphany]\nask-for-default=false\n',
        );
        expect(fs.existsSync(session)).toBe(false);
    });

    it('STEAMENTRY-02: adding it where only GNOME Web is says the bar stays', () => {
        expect(run(['shortcut', 'add']).stdout).not.toContain('bar');
        expect(run(['shortcut', 'add'], { miniBrowser: false }).stdout).toContain(
            'GNOME Web, which keeps its bar',
        );
    });

    it.each<[string, Pc, string]>([
        ['GameSlate is stopped', { mainPid: 0 }, "isn't running"],
        ["the port is another program's", { listeners: listenedBy(999) }, "isn't GameSlate's"],
        /* the pid's digits inside another's are not a match */
        ['a longer pid is on the port', { listeners: listenedBy(42421) }, "isn't GameSlate's"],
        ['nothing listens yet', { listeners: '' }, 'still starting'],
        ['the unit names no port', { environment: 'A=1' }, 'names no port'],
        ['systemd gives no answer', { failing: 'systemctl' }, "couldn't say how"],
        ["the ports can't be listed", { failing: 'ss' }, "couldn't say which program"],
    ])('STEAMENTRY-02: when %s, says why on the TV and never opens the port', (_, pc, why) => {
        const refused = run([], pc);
        expect(refused.stderr).toContain(why);
        const page = path.join(profile(), 'refused.html');
        expect(said('MiniBrowser-args')).toBe(`--full-screen\nfile://${page}\n`);
        const shown = fs.readFileSync(page, 'utf8');
        expect(shown).toContain(why);
        expect(shown).toContain('press the Steam button and choose Exit Game');
    });

    it('STEAMENTRY-02: the port is the last the unit sets, as systemd takes it', () => {
        run([], { environment: 'GAMESLATE_PORT=1 GAMESLATE_PORT=4399' });
        expect(said('MiniBrowser-args')).toContain('http://localhost:4399/');
    });

    it("carries the product's name, and parses as bash", () => {
        expect(fs.readFileSync(SCRIPT, 'utf8')).toContain(`\nNAME="${PRODUCT_NAME}"\n`);
        expect(spawnSync('bash', ['-n', SCRIPT], { encoding: 'utf8' }).stderr).toBe('');
        expect(run(['nonsense']).status).toBe(2);
    });
});

describe('asking before it is added', () => {
    const answer = (text: string) => fs.writeFileSync(path.join(root, 'tty'), text);

    it.each([
        ['y\n', true],
        ['Yes\n', true],
        ['\n', false],
        ['n\n', false],
        ['', false],
        ['yikes\n', false],
    ])('STEAMENTRY-07: the answer %j adds it: %s', (text, added) => {
        answer(text);
        const offered = run(['offer']);
        expect(offered.status).toBe(0);
        expect(offered.stdout).toContain('Add GameSlate to Steam so it opens from the TV?');
        expect(fs.existsSync(entryFile())).toBe(added);
    });

    it('STEAMENTRY-07: once it is there it is not asked again, and after a removal it is', () => {
        answer('y\n');
        run(['offer']);
        expect(run(['offer']).stdout).toBe('');
        run(['shortcut', 'remove']);
        expect(run(['offer']).stdout).toContain('Add GameSlate to Steam');
    });

    it('STEAMENTRY-07: an entry removed and then emptied out by ChimeraOS is asked about again, never put back', () => {
        run(['shortcut', 'add']);
        run(['shortcut', 'remove']);
        fs.writeFileSync(entryFile(), '[]\n');
        const offered = run(['offer']);
        expect(offered.status).toBe(0);
        expect(offered.stdout).toContain('shortcut add');
        expect(fs.readFileSync(entryFile(), 'utf8')).toBe('[]\n');
    });

    it('STEAMENTRY-07: with no terminal to ask at, nothing is added and it says how to', () => {
        const offered = run(['offer']);
        expect(offered.status).toBe(0);
        expect(offered.stdout).toBe(`To open GameSlate from Steam, run: ${SCRIPT} shortcut add\n`);
        expect(offered.stderr).toBe('');
        expect(fs.existsSync(entryFile())).toBe(false);
    });

    it.each(['offer', 'shortcut add'])(
        'STEAMENTRY-08: with neither browser, `%s` says so and writes nothing',
        command => {
            answer('y\n');
            const none = run(command.split(' '), { miniBrowser: false, epiphany: false });
            expect(none.status).toBe(0);
            expect(none.stdout).toBe(
                "This PC has no browser GameSlate can use, so it can't be opened from Steam here.\n",
            );
            expect(fs.existsSync(entryFile())).toBe(false);
        },
    );
});
