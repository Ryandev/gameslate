import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { UPDATE_REQUESTS } from '../packages/daemon/src/updates/linux-requests.js';
import { LINUX_UNINSTALL_COMMANDS } from '../packages/web/src/panels/UninstallLinux.js';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import { classify } from '../deploy/linux/verify-release.mjs';
import {
    build,
    LINUX,
    newPc,
    read,
    REPO,
    server,
    tmp,
    UPDATE_UNITS,
    write,
    type Pc,
} from './linux-install-rig.js';

/* The two user units that install an update (docs/specs/linux-install.md, LINUXINSTALL-66 to 70). Their
 * text is checked here; that systemd does what it says is for a real PC. */

const service = read(LINUX, 'mabel-update.service').toString();
const waits = read(LINUX, 'mabel-update.path').toString();
/* every value of a directive, in order */
const valuesOf = (unit: string, key: string): string[] =>
    unit
        .split('\n')
        .filter(line => line.startsWith(`${key}=`))
        .map(line => line.slice(key.length + 1));
const unitDir = (pc: Pc): string => path.join(pc.home, '.config/systemd/user');
const dataOf = (pc: Pc): string => path.join(pc.home, '.local/share/mabel');

describe('the units', () => {
    it('LINUXINSTALL-66: wait for the two requests the updater takes, in Mabel’s runtime folder, and for nothing else', () => {
        const requests = Object.values(UPDATE_REQUESTS).map(name => `%t/mabel/${name}`);
        expect(valuesOf(waits, 'PathExists')).toEqual(requests);
        expect(waits).not.toMatch(/^Path(Changed|Modified|ExistsGlob)|^DirectoryNotEmpty/m);
        expect(valuesOf(waits, 'Unit')).toEqual(['mabel-update.service']);
        expect(valuesOf(service, 'ConditionPathExists')).toEqual(
            expect.arrayContaining(requests.map(file => `|${file}`)),
        );
        expect(read(REPO, 'deploy/mabel.service').toString()).toContain('RuntimeDirectory=mabel\n');
    });

    it('LINUXINSTALL-67: the service runs only what is installed, with nothing from outside that could change it', () => {
        const installed = '%h/.local/share/mabel';
        expect(valuesOf(service, 'ExecStart')).toEqual([
            `${installed}/node/bin/node ${installed}/mabel.mjs apply-update`,
        ]);
        expect(valuesOf(service, 'Type')).toEqual(['oneshot']);
        expect(valuesOf(service, 'NoNewPrivileges')).toEqual(['yes']);
        expect(valuesOf(service, 'UMask')).toEqual(['0077']);
        expect(valuesOf(service, 'TimeoutStartSec')).toEqual(['infinity']);
        const unset = valuesOf(service, 'UnsetEnvironment').join(' ').split(' ');
        /* every variable the installer takes from outside, but the port the unit gives itself */
        const scripts = ['install.sh', 'install-release.sh'].map(name =>
            read(LINUX, name).toString(),
        );
        const taken = new Set(
            [...scripts.join('\n').matchAll(/\$\{(MABEL_[A-Z_]+)[:+-]/g)].map(found => found[1]),
        );
        taken.delete('MABEL_PORT');
        expect(taken.size).toBeGreaterThan(4);
        expect(unset).toEqual(
            expect.arrayContaining([
                ...taken,
                'NODE_OPTIONS',
                'NODE_EXTRA_CA_CERTS',
                'NODE_TLS_REJECT_UNAUTHORIZED',
                'LD_PRELOAD',
                'LD_LIBRARY_PATH',
                'LD_AUDIT',
                'OPENSSL_CONF',
                'TMPDIR',
                'TAR_OPTIONS',
                'MABEL_SOCK',
            ]),
        );
        expect(valuesOf(service, 'Environment')).toEqual([
            'MABEL_PORT=4310',
            'HOME=%h',
            'XDG_RUNTIME_DIR=%t',
            'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
        ]);
        expect(service).toMatch(/^# No Before= or After= mabel\.service/m);
        expect(service).not.toMatch(/^(Before|After|Requires|PartOf|BindsTo|Conflicts)=/m);
    });

    it('LINUXINSTALL-67: a request that can’t be taken away is answered 10 s apart, then no longer', () => {
        /* ExecStopPost runs after every end, a failed one too, and the service isn't over before it is:
         * only then does systemd look at the request again */
        const [pause = ''] = valuesOf(service, 'ExecStopPost');
        const spacedS = Number(/^\/bin\/sh -c 'sleep (\d+)'$/.exec(pause)?.[1]);
        expect(spacedS).toBe(10);
        expect(valuesOf(service, 'Restart')).toEqual([]);
        const [intervalS = NaN] = valuesOf(service, 'StartLimitIntervalSec').map(Number);
        const [runs = NaN] = valuesOf(service, 'StartLimitBurst').map(Number);
        expect({ intervalS, runs }).toEqual({ intervalS: 600, runs: 20 });
        /* so spaced, the limit is still reached, with 15 s to spare for each run itself */
        expect((spacedS + 15) * runs).toBeLessThan(intervalS);
        /* and the limit is the service's: in [Service] systemd would ignore it */
        expect(service.indexOf('StartLimitBurst=')).toBeLessThan(service.indexOf('[Service]'));
    });

    it('LINUXINSTALL-68: at login the service runs only for what a stop left, and puts a swap right with the shell alone', async () => {
        const left = valuesOf(service, 'ConditionPathExists').filter(file => file.includes('%h'));
        expect(left).toEqual(
            ['.swap/mark', 'update/attempt.json', 'update/work'].map(
                file => `|%h/.local/share/mabel/${file}`,
            ),
        );
        /* any one of them is enough, and with none the unit doesn't run */
        expect(valuesOf(service, 'ConditionPathExists').every(file => file.startsWith('|'))).toBe(
            true,
        );
        for (const unit of [service, waits])
            expect(valuesOf(unit, 'WantedBy')).toEqual(['default.target']);

        /* the line itself, after a power cut with the new files in and Node among them */
        const [line = ''] = valuesOf(service, 'ExecStartPre');
        const script =
            /^-\/bin\/sh -c '([^']+)'$/.exec(line)?.[1]?.replaceAll('%h', '$HOME') ?? 'exit 99';
        const { pc, next } = await stoppedHalfway();
        fs.rmSync(path.join(dataOf(pc), 'node'), { recursive: true });
        const login = await pc.run({}, [], `${script}\n`);
        expect(login.code, login.err).toBe(0);
        expect(read(dataOf(pc), '.mabel-version').toString()).toBe('1.2.3\n');
        expect(read(dataOf(pc), 'node/.mabel-node-sha256').toString().trim()).not.toBe(
            next.nodeSha,
        );
        /* and it does nothing when there is no mark */
        const calls = pc.calls().length;
        expect((await pc.run({}, [], `${script}\n`)).code).toBe(0);
        expect(pc.calls()).toHaveLength(calls);
    });

    it('LINUXINSTALL-67: systemd reads both without a complaint but for the program that isn’t installed here', ({
        skip,
    }) => {
        if (spawnSync('systemd-analyze', ['--version']).status !== 0) skip();
        const files = UPDATE_UNITS.map(name => {
            write(path.join(tmp, name), read(LINUX, name));
            return path.join(tmp, name);
        });
        const said = spawnSync('systemd-analyze', ['verify', '--user', ...files], {
            encoding: 'utf8',
        });
        const complaints = said.stderr
            .split('\n')
            .filter(
                line =>
                    line.includes('mabel-update') &&
                    !line.includes('node/bin/node is not executable'),
            );
        expect(complaints).toEqual([]);
    });
});

/* 1.2.3 installed, and the PC off as a 1.3.0 with another Node was about to start */
async function stoppedHalfway() {
    server.publish(build('1.2.3'));
    const pc = newPc(server);
    expect((await pc.run()).code).toBe(0);
    const next = build('1.3.0', { newNode: true });
    server.publish(next);
    write(path.join(pc.state, 'on-restart'), 'kill -KILL "$PPID"');
    expect((await pc.run()).code).toBe(137);
    fs.rmSync(path.join(pc.state, 'on-restart'));
    expect(fs.existsSync(path.join(dataOf(pc), '.swap/mark'))).toBe(true);
    return { pc, next };
}

describe('the installer and the units', () => {
    const ENABLED = `--user enable ${UPDATE_UNITS.join(' ')}`;

    it('LINUXINSTALL-70: puts both in place, and sets them going once the new Mabel has answered', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        for (const unit of UPDATE_UNITS) expect(read(unitDir(pc), unit)).toEqual(read(LINUX, unit));
        const calls = pc.calls();
        expect(calls.indexOf(ENABLED)).toBeGreaterThan(
            calls.indexOf('--user restart mabel.service'),
        );
        expect(calls.indexOf('--user restart mabel-update.path')).toBeGreaterThan(
            calls.indexOf(ENABLED),
        );
        /* a second run writes neither again, and leaves one that waits alone */
        const again = await pc.run();
        expect(again.out).toContain('Nothing to change');
        expect(pc.calls().slice(calls.length).join()).not.toMatch(/ (re)?start /);
    });

    it('LINUXINSTALL-70: an update that is put back puts back what was there: none, or the units as they were', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const broken = build('1.3.0', { daemon: 'process.exit(1)\n' });
        server.publish(broken);
        for (const unit of UPDATE_UNITS) write(path.join(unitDir(pc), unit), 'as it was\n');
        const started = pc.calls().length;
        expect((await pc.run({ MABEL_WAIT_SECONDS: '1' })).code).toBe(1);
        for (const unit of UPDATE_UNITS)
            expect(read(unitDir(pc), unit).toString()).toBe('as it was\n');
        expect(pc.calls().slice(started)).not.toContain(ENABLED);
        for (const unit of UPDATE_UNITS) fs.rmSync(path.join(unitDir(pc), unit));
        expect((await pc.run({ MABEL_WAIT_SECONDS: '1' })).code).toBe(1);
        expect(fs.readdirSync(unitDir(pc))).toEqual(['mabel.service']);
    });

    it('LINUXINSTALL-70: when systemd won’t take them, the install stands and says this PC won’t update itself', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        write(path.join(pc.state, 'updater-refused'), '');
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain("Mabel on this PC won't update itself");
        expect(run.out).toContain('Mabel 1.2.3 is installed and running');
        fs.rmSync(path.join(pc.state, 'updater-refused'));
        expect((await pc.run()).out).not.toContain("won't update itself");
    });

    it('LINUXINSTALL-70: the uninstall commands take both away', () => {
        const lines = LINUX_UNINSTALL_COMMANDS.split('\n');
        const stops = 'systemctl --user disable --now mabel-update.path mabel-update.service';
        /* before Mabel, and once more after it: an update that was running may have started it again */
        expect(lines.slice(0, 3)).toEqual([
            stops,
            'systemctl --user disable --now mabel.service',
            stops,
        ]);
        expect(lines[3]).toMatch(/^rm -f /);
        for (const unit of UPDATE_UNITS)
            expect(lines.find(line => line.startsWith('rm -f '))).toContain(
                `~/.config/systemd/user/${unit}`,
            );
    });

    it('LINUXINSTALL-16, 58: the tarball carries them, vouched for by its signed entry alone', () => {
        for (const unit of UPDATE_UNITS) {
            expect(RELEASE_FILES).toContainEqual([`deploy/linux/${unit}`, unit]);
            expect(classify(unit)).toBe('entry');
        }
    });
});

it('LINUXINSTALL-69: the developers’ deploys install no update unit, and take the version record away', () => {
    for (const script of ['tools/deploy-chimeraos.mjs', 'deploy/install-chimeraos.sh']) {
        const text = read(REPO, script).toString();
        expect(text, script).not.toContain('mabel-update');
        expect(text, script).toContain('rm -f ~/.local/share/mabel/.mabel-version');
        /* before Mabel is started again */
        expect(text.indexOf('rm -f ~/.local/share/mabel/.mabel-version')).toBeLessThan(
            text.indexOf('systemctl --user restart mabel.service'),
        );
    }
    /* nothing else in either writes one: the Linux path run only reads it, on a PC thrown away */
    expect(
        execFileSync(
            'grep',
            ['-rl', '--include=*.mjs', '--include=*.sh', '.mabel-version', 'deploy', 'tools'],
            {
                cwd: REPO,
                encoding: 'utf8',
            },
        )
            .trim()
            .split('\n')
            .sort(),
    ).toEqual([
        'deploy/install-chimeraos.sh',
        'deploy/linux/install-release.sh',
        'tools/deploy-chimeraos.mjs',
        'tools/linux-path.mjs',
    ]);
});
