import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RESET_PAGE_PATH } from '../packages/daemon/src/pairing/reset-page.js';

/*
 * The gaming PC's "Reset GameSlate pairing" Steam shortcut (PAIRING-19): deploy/gs-reset-pairing
 * writes ChimeraOS's shortcut file and opens the Reset page in GNOME Web, run here with a scratch
 * HOME and stand-ins for systemctl, ss and epiphany on PATH.
 */

const SCRIPT = fileURLToPath(new URL('../deploy/gs-reset-pairing', import.meta.url));
const readRepo = (file: string) =>
    fs.readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8');

const DAEMON_PID = 4242;
let root = '';
const home = () => path.join(root, 'home');
const shortcutFile = () =>
    path.join(home(), '.local/share/chimera/shortcuts/chimera.gameslate.yaml');

interface Unit {
    /** the unit's Environment line */
    environment: string;
    mainPid: number;
    /** the pid ss lists on the port */
    listenerPid: number;
}
const RUNNING: Unit = {
    environment: 'GAMESLATE_PORT=4399 GAMESLATE_NETWORK_ACCESS=always',
    mainPid: DAEMON_PID,
    listenerPid: DAEMON_PID,
};

/** Stand-ins: systemctl gives the unit's environment and pid, ss lists the port's process, and
 * epiphany writes its arguments and environment where the test reads them. */
function fakes(unit: Unit): string {
    const bin = path.join(root, 'bin');
    fs.mkdirSync(bin, { recursive: true });
    const script = (name: string, body: string) =>
        fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    script(
        'systemctl',
        `case "$*" in
  *Environment*) echo "${unit.environment}" ;;
  *MainPID*) echo ${unit.mainPid} ;;
  *) exit 1 ;;
esac`,
    );
    script(
        'ss',
        `echo 'LISTEN 0 511 [::1]:4399 [::]:* users:(("node",pid=${unit.listenerPid},fd=22))'`,
    );
    script(
        'epiphany',
        `printf '%s\\n' "$@" > "${root}/epiphany-args"
echo "$GSETTINGS_BACKEND $XDG_CONFIG_HOME" > "${root}/epiphany-env"`,
    );
    return bin;
}

function run(args: string[], unit: Unit = RUNNING) {
    const bin = fakes(unit);
    return spawnSync('bash', [SCRIPT, ...args], {
        encoding: 'utf8',
        env: {
            PATH: `${bin}:${process.env.PATH ?? ''}`,
            HOME: home(),
            GS_RESET_EPIPHANY: path.join(bin, 'epiphany'),
        },
    });
}

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-reset-pairing-'));
    fs.mkdirSync(home());
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('the "Reset GameSlate pairing" shortcut (PAIRING-19)', () => {
    it("PAIRING-19: `shortcut add` writes ChimeraOS's shortcut, running this script", () => {
        const added = run(['shortcut', 'add']);
        expect(added.status).toBe(0);
        expect(parse(fs.readFileSync(shortcutFile(), 'utf8'))).toEqual([
            {
                name: 'Reset GameSlate pairing',
                cmd: `"${home()}/.local/bin/gs-reset-pairing"`,
                dir: home(),
                hidden: false,
            },
        ]);
    });

    it('PAIRING-19: `shortcut remove` marks the same shortcut deleted, which ChimeraOS drops from Steam', () => {
        run(['shortcut', 'add']);
        const [added] = parse(fs.readFileSync(shortcutFile(), 'utf8')) as object[];
        expect(run(['shortcut', 'remove']).status).toBe(0);
        /* ChimeraOS matches a shortcut by its name and command */
        expect(parse(fs.readFileSync(shortcutFile(), 'utf8'))).toEqual([
            { ...added, deleted: true },
        ]);
    });

    it("PAIRING-19: opens the Reset page on the unit's port, in a private GNOME Web that asks no default-browser question", () => {
        const opened = run([]);
        expect(opened.stderr).toBe('');
        expect(opened.status).toBe(0);
        expect(fs.readFileSync(path.join(root, 'epiphany-args'), 'utf8').split('\n')).toEqual([
            '--private-instance',
            `http://localhost:4399${RESET_PAGE_PATH}`,
            '',
        ]);
        const config = path.join(home(), '.local/share/gameslate/reset-browser');
        expect(fs.readFileSync(path.join(root, 'epiphany-env'), 'utf8').trim()).toBe(
            `keyfile ${config}`,
        );
        expect(fs.readFileSync(path.join(config, 'glib-2.0/settings/keyfile'), 'utf8')).toBe(
            '[org/gnome/epiphany]\nask-for-default=false\n',
        );
    });

    it.each([
        ['the port has another listener', { ...RUNNING, listenerPid: 999 }, "isn't GameSlate's"],
        ['GameSlate is stopped', { ...RUNNING, mainPid: 0 }, "GameSlate isn't running"],
        [
            'the unit names no port',
            { ...RUNNING, environment: 'GAMESLATE_NETWORK_ACCESS=always' },
            'names no port',
        ],
    ])('PAIRING-19: when %s, says why on the TV and opens no page', (_, unit, why) => {
        const refused = run([], unit);
        expect(refused.stderr).toContain(why);
        const [, url, end] = fs.readFileSync(path.join(root, 'epiphany-args'), 'utf8').split('\n');
        expect(end).toBe('');
        const page = path.join(home(), '.local/share/gameslate/reset-browser/refused.html');
        expect(url).toBe(`file://${page}`);
        const shown = fs.readFileSync(page, 'utf8');
        expect(shown).toContain(why);
        expect(shown).toContain('press the Steam button and choose Exit Game');
        expect(url).not.toContain(RESET_PAGE_PATH);
    });

    it('PAIRING-19: the port is the last the unit sets, as systemd takes it', () => {
        run([], { ...RUNNING, environment: 'GAMESLATE_PORT=1 GAMESLATE_PORT=4399' });
        expect(fs.readFileSync(path.join(root, 'epiphany-args'), 'utf8')).toContain(
            `http://localhost:4399${RESET_PAGE_PATH}`,
        );
    });

    it('refuses to write a shortcut for a home folder with a quote in it', () => {
        fs.renameSync(home(), `${home()}'s`);
        const bin = fakes(RUNNING);
        const refused = spawnSync('bash', [SCRIPT, 'shortcut', 'add'], {
            encoding: 'utf8',
            env: { PATH: `${bin}:${process.env.PATH ?? ''}`, HOME: `${home()}'s` },
        });
        expect(refused.status).toBe(1);
        expect(fs.existsSync(path.join(`${home()}'s`, '.local/share/chimera'))).toBe(false);
    });

    it('PAIRING-19: install-chimeraos.sh installs it and adds the shortcut; a deploy keeps it current', () => {
        const install = readRepo('deploy/install-chimeraos.sh');
        expect(install).toContain(
            'scp "$ROOT_DIR/deploy/gs-reset-pairing" "$HOST:~/.local/bin/gs-reset-pairing"',
        );
        expect(install).toContain('"$HOME/.local/bin/gs-reset-pairing" shortcut add');
        const deploy = readRepo('tools/deploy-chimeraos.mjs');
        expect(deploy).toContain("'gs-reset-pairing',");
        expect(deploy).toContain('~/.local/bin/gs-reset-pairing shortcut add');
    });

    it('parses as bash', () => {
        const checked = spawnSync('bash', ['-n', SCRIPT], { encoding: 'utf8' });
        expect(checked.stderr).toBe('');
        expect(checked.status).toBe(0);
    });
});
