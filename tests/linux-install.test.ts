import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PORT_TAKEN_EXIT } from '../packages/daemon/src/cli/start-notes.js';
import {
    REPO,
    STUB,
    VERSION,
    ADDRESS,
    sha256,
    read,
    write,
    otherKey,
    tmp,
    type Tamper,
    build,
    tarCalls,
    newPc,
    listing,
    desktopUnit,
    tarEntry,
    tarGz,
    decodeQr,
    server,
} from './linux-install-rig.js';

/* The one-step Linux install (docs/specs/linux-install.md): installing, and what is refused. */

describe('the stub and the installer, end to end', () => {
    it('LINUXINSTALL-01, 08, 09, 10, 11, 12, 32: installs the latest release under the home folder and shows the address and QR', async () => {
        server.publish(build('1.2.2', {}), false);
        const latest = build(VERSION);
        server.publish(latest);
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.err).not.toMatch(/^Mabel install:/m);
        expect(run.code).toBe(0);
        expect(run.out).toContain(`Installing Mabel ${VERSION}`);
        /* LINUXINSTALL-09: the app, the command and the unit are under the home folder, and no more */
        const data = path.join(pc.home, '.local/share/mabel');
        expect(read(data, 'mabel.mjs').toString()).toContain(`fake daemon ${VERSION}`);
        expect(read(data, 'web/index.html').toString()).toContain(VERSION);
        /* PLUGINS-69: the tarball holds no plugin, so the install makes no plugins folder */
        expect(fs.existsSync(path.join(data, 'plugins'))).toBe(false);
        expect(fs.readFileSync(path.join(data, '.mabel-version'), 'utf8').trim()).toBe(VERSION);
        for (const folder of ['installed', 'local-assets', 'downloads'])
            expect(fs.statSync(path.join(data, folder)).isDirectory()).toBe(true);
        /* LINUXINSTALL-10: its own Node, with the sha256 it was checked against */
        expect(fs.readFileSync(path.join(data, 'node/.mabel-node-sha256'), 'utf8').trim()).toBe(
            latest.nodeSha,
        );
        expect(fs.statSync(path.join(pc.home, '.local/bin/mabel')).mode & 0o111).not.toBe(0);
        /* LINUXINSTALL-26: the desktop's unit, the release's own without the gaming PC's lines */
        expect(read(pc.home, '.config/systemd/user/mabel.service').toString()).toBe(
            desktopUnit(read(REPO, 'deploy/mabel.service').toString()),
        );
        /* the unit is enabled and started, as the player, with systemctl --user only */
        const calls = pc.calls();
        expect(calls).toContain('--user daemon-reload');
        expect(calls).toContain('--user enable mabel.service');
        expect(calls).toContain('--user restart mabel.service');
        /* LINUXINSTALL-15: the only system program called was systemctl --user */
        expect(calls.every(c => c.startsWith('--user '))).toBe(true);
        expect(fs.existsSync(path.join(pc.state, 'forbidden'))).toBe(false);
        /* only these two folders of the home folder were written, and the temporary one is gone */
        expect(fs.readdirSync(pc.home).sort()).toEqual(['.config', '.local']);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
        /* the daemon's own links, and a QR that decodes to the IP address link */
        expect(run.out).toContain("If that doesn't open: " + ADDRESS);
        expect(decodeQr(run.out)).toBe(ADDRESS);
        expect(run.out).toContain(`Mabel ${VERSION} is installed and running.`);
        /* LINUXINSTALL-26: install-open is the last thing it says */
        expect(run.out.trimEnd().endsWith('FAKE install-open ran')).toBe(true);
        /* LINUXINSTALL-32: every file of the tag is asked for by refs/tags/, never by a bare name
         * that a branch could share */
        const raw = server.requests.filter(r => r.startsWith('GET /raw/'));
        expect(raw.length).toBeGreaterThan(8);
        expect(raw.every(r => r.startsWith(`GET /raw/refs/tags/v${VERSION}/`))).toBe(true);
    });

    it('LINUXINSTALL-01: MABEL_VERSION installs that release, with or without the v', async () => {
        server.publish(build('1.2.2', {}), false);
        server.publish(build(VERSION));
        for (const spelled of ['1.2.2', 'v1.2.2']) {
            const pc = newPc(server);
            const run = await pc.run({ MABEL_VERSION: spelled });
            expect(run.code, run.err).toBe(0);
            expect(read(pc.home, '.local/share/mabel/mabel.mjs').toString()).toContain(
                'fake daemon 1.2.2',
            );
            fs.rmSync(pc.home, { recursive: true, force: true });
        }
        const pc = newPc(server);
        for (const bad of ['1.2', '1.2.3.4', '../1.2.3', '1.2.x', 'latest', '1..3'])
            expect((await pc.run({ MABEL_VERSION: bad })).code, bad).toBe(1);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it("LINUXINSTALL-13: a second run changes nothing and says so; a new release replaces the app and keeps the player's folders", async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const data = path.join(pc.home, '.local/share/mabel');
        write(path.join(data, 'installed/mine/manifest.json'), 'a plugin the player added');
        write(path.join(data, 'local-assets/map.png'), 'a built map');
        write(path.join(data, 'downloads/file.bin'), 'a download');
        const before = listing(pc.home);
        const callsBefore = pc.calls().length;

        const again = await pc.run();
        expect(again.code).toBe(0);
        expect(again.out).toContain(
            `Nothing to change: Mabel ${VERSION} was already installed and is running.`,
        );
        expect(again.out).not.toMatch(/^\s+(installed|wrote|put|started|stopped|made)/m);
        expect(again.out).toContain('already as it should be');
        expect(listing(pc.home)).toEqual(before);
        const later = pc.calls().slice(callsBefore);
        expect(later.some(c => /restart|stop|start/.test(c))).toBe(false);

        server.publish(build('1.3.0'));
        const update = await pc.run();
        expect(update.code).toBe(0);
        expect(update.out).toContain('stopped Mabel to replace it');
        expect(update.out).toContain('installed Mabel 1.3.0');
        expect(read(data, 'mabel.mjs').toString()).toContain('fake daemon 1.3.0');
        expect(read(data, 'installed/mine/manifest.json').toString()).toBe(
            'a plugin the player added',
        );
        expect(read(data, 'local-assets/map.png').toString()).toBe('a built map');
        expect(read(data, 'downloads/file.bin').toString()).toBe('a download');
        expect(pc.calls().slice(callsBefore)).toContain('--user restart mabel.service');
    });

    it('LINUXINSTALL-11: a service that has stopped is started again, though nothing changed', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        await pc.run();
        fs.rmSync(path.join(pc.state, 'active'));
        const before = pc.calls().length;
        const again = await pc.run();
        expect(again.code).toBe(0);
        expect(pc.calls().slice(before)).toContain('--user restart mabel.service');
    });

    it('LINUXINSTALL-11: fails, saying where the log is, when Mabel never answers', async () => {
        server.publish(build(VERSION, { daemon: 'process.exit(1)\n' }));
        const pc = newPc(server);
        const run = await pc.run({ MABEL_WAIT_SECONDS: '1' });
        expect(run.code).toBe(1);
        expect(run.err).toContain("didn't answer within 1 seconds");
        expect(run.err).toContain('journalctl --user -u mabel');
    });

    /* a program of the player's own holding the port, on a port the system gave this test */
    async function holdPort(): Promise<{ port: string; close: () => Promise<void> }> {
        const holder = net.createServer(socket => socket.end());
        await new Promise<void>(resolve => holder.listen(0, '127.0.0.1', resolve));
        const address = holder.address();
        const port = typeof address === 'object' && address !== null ? address.port : 0;
        expect(port).toBeGreaterThan(0);
        return { port: String(port), close: () => new Promise(done => holder.close(() => done())) };
    }

    it('LINUXINSTALL-38 (b): the unit leaves a start that found its port taken stopped, and the installed unit has it', async () => {
        const unit = fs.readFileSync(path.join(REPO, 'deploy/mabel.service'), 'utf8');
        expect(unit).toContain(`\nRestartPreventExitStatus=${PORT_TAKEN_EXIT}\n`);
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        expect(read(pc.home, '.config/systemd/user/mabel.service').toString()).toContain(
            `\nRestartPreventExitStatus=${PORT_TAKEN_EXIT}\n`,
        );
    });

    it('LINUXINSTALL-38 (c): a port another program holds is said so, and no success is claimed', async () => {
        server.publish(build(VERSION, { daemon: 'process.exit(1)\n' }));
        const pc = newPc(server);
        const held = await holdPort();
        try {
            const run = await pc.run({ MABEL_PORT: held.port });
            expect(run.code).toBe(1);
            expect(run.err).toContain(`Another program is using port ${held.port}`);
            expect(run.err).not.toContain("didn't answer");
            expect(run.out).not.toContain('installed and running');
            expect(pc.calls().filter(c => c.includes('restart'))).toEqual([]);
        } finally {
            await held.close();
        }
    });

    it('LINUXINSTALL-38 (c): a Mabel already answering that is not this install is not "installed and running"', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const held = await holdPort();
        try {
            const run = await pc.run({ MABEL_PORT: held.port });
            expect(run.code).toBe(1);
            expect(run.err).toContain(`Another Mabel is already answering on port ${held.port}`);
            expect(run.out).not.toContain('installed and running');
            expect(pc.calls().filter(c => c.includes('restart'))).toEqual([]);
        } finally {
            await held.close();
        }
    });

    it('LINUXINSTALL-12: with no home-network address it says so and draws no QR', async () => {
        server.publish(build(VERSION, { daemon: 'console.log("Mabel links:");\n' }));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(0);
        expect(run.out).toContain('found no home-network address');
        expect(run.out).not.toContain('\u2580');
    });

    it('LINUXINSTALL-14, 15: says what a ptrace_scope of 1 means, and never changes a setting', async () => {
        server.publish(build(VERSION));
        const quiet = newPc(server);
        write(path.join(quiet.state, 'ptrace_scope'), '0\n');
        const none = await quiet.run({
            MABEL_YAMA_FILE: path.join(quiet.state, 'ptrace_scope'),
        });
        expect(none.out).not.toContain('ptrace_scope');

        fs.rmSync(quiet.home, { recursive: true, force: true });
        fs.mkdirSync(quiet.home);
        const yama = path.join(quiet.state, 'ptrace_scope');
        write(yama, '1\n');
        const run = await quiet.run({ MABEL_YAMA_FILE: yama });
        expect(run.code).toBe(0);
        expect(run.out).toContain('kernel.yama.ptrace_scope is 1');
        expect(run.out).toContain('mabel run -- ');
        expect(run.out).toContain('leaves that setting alone');
        expect(read(yama).toString()).toBe('1\n');
        /* neither sysctl nor sudo (nor su, pkexec) was ever called, in either run */
        expect(fs.existsSync(path.join(quiet.state, 'forbidden'))).toBe(false);
    });
});

describe('what the stub refuses', () => {
    it('LINUXINSTALL-02: a system that is not Linux, before any download', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run({ FAKE_UNAME_S: 'Darwin' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('this installer is for Linux');
        expect(run.err).toContain('macOS isn');
        expect(run.err).toContain('Nothing was installed.');
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-02: a computer that is not x86_64', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run({ FAKE_UNAME_M: 'aarch64' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('x86_64');
        expect(server.requests).toEqual([]);
    });

    it('LINUXINSTALL-02: no HOME, or HOME that is not a folder', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        for (const home of [undefined, '', 'relative', path.join(tmp, 'nope')]) {
            const run = await pc.run({ HOME: home });
            expect(run.code, String(home)).toBe(1);
            expect(run.err).toMatch(/HOME isn't set to a folder|doesn't exist/);
            expect(run.err).toContain('Nothing was installed.');
        }
        expect(server.requests).toEqual([]);
    });

    it.each(['curl', 'tar', 'systemctl', 'mktemp', 'gzip', 'find', 'sort'])(
        'LINUXINSTALL-02: %s missing is named, before any download',
        async tool => {
            server.publish(build(VERSION));
            const pc = newPc(server);
            const run = await pc.run({}, [tool]);
            expect(run.code).toBe(1);
            expect(run.err).toMatch(new RegExp(`these programs are missing:.*\\b${tool}\\b`));
            expect(server.requests).toEqual([]);
            expect(fs.readdirSync(pc.home)).toEqual([]);
        },
    );

    it('LINUXINSTALL-02: names every missing tool, and a missing sha256 tool', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run({}, ['curl', 'tar', 'sha256sum', 'shasum']);
        expect(run.err).toContain('curl tar sha256sum');
    });

    it('LINUXINSTALL-03: a Node that is not the pinned one stops the install before it is unpacked or run', async () => {
        server.publish(build(VERSION, { nodePinSha: sha256('another Node') }));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("doesn't match the sha256 the release pins");
        expect(server.requests.some(r => r.includes('/releases/download/'))).toBe(false);
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it('LINUXINSTALL-04: a tarball that does not match its sha256 is refused before it is opened', async () => {
        /* the honest tarball and entry: only the `.sha256` file is wrong */
        const built = build(VERSION, { tarballSha: sha256('something else') });
        server.publish(built);
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain(`mabel-${VERSION}.tar.gz doesn't match its sha256`);
        expect(run.err).not.toContain('readable archive');
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it.each([
        ['a release with no Linux entry', () => ({ noLinuxEntry: true })],
        [
            'a Linux entry that names another tarball',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), sha256: 'a'.repeat(64) },
                }),
            }),
        ],
        ['a Linux entry signed by another key', () => ({ linuxSignedBy: otherKey })],
    ] as Array<[string, () => Tamper]>)(
        'LINUXINSTALL-20: the stub refuses %s, and installs nothing',
        async (_name, tamper) => {
            server.publish(build(VERSION, tamper()));
            const pc = newPc(server);
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toMatch(
                /the release failed its checks|404|couldn't download|not found/i,
            );
            expect(fs.readdirSync(pc.home)).toEqual([]);
            expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
            /* the order: no tar call names the release's tarball (list or unpack) */
            expect(tarCalls(pc).filter(c => c.includes(`mabel-${VERSION}.tar.gz`))).toEqual([]);
        },
    );

    it('LINUXINSTALL-20: a good release is checked first, then listed and unpacked (the order the others rely on)', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(0);
        expect(run.out).toContain('signed entry and tarball checked');
        const onTarball = tarCalls(pc).filter(c => c.includes(`mabel-${VERSION}.tar.gz`));
        expect(onTarball.length).toBeGreaterThanOrEqual(3);
    });

    it('LINUXINSTALL-05: a tarball holding a link, a device, an absolute name or a .. name is refused before it is unpacked', async () => {
        const top = `mabel-${VERSION}`;
        const kinds: Record<string, Buffer[]> = {
            symlink: [tarEntry(`${top}/`, 'dir'), tarEntry(`${top}/web`, 'symlink', '', '/etc')],
            hardlink: [
                tarEntry(`${top}/`, 'dir'),
                tarEntry(`${top}/web`, 'hardlink', '', '/etc/passwd'),
            ],
            device: [tarEntry(`${top}/`, 'dir'), tarEntry(`${top}/null`, 'chardev')],
            dotdot: [tarEntry(`${top}/`, 'dir'), tarEntry('../mabel.mjs', 'file', 'x')],
            dotdotInside: [tarEntry(`${top}/../../x`, 'file', 'x')],
            absolute: [tarEntry('/tmp/mabel-linux-test-evil', 'file', 'x')],
        };
        for (const [kind, entries] of Object.entries(kinds)) {
            const built = build(VERSION, { tarballBytes: tarGz(entries) });
            server.publish(built);
            const pc = newPc(server);
            const run = await pc.run();
            expect(run.code, kind).toBe(1);
            expect(run.err, kind).toMatch(/holds a link|leaves its folder/);
            expect(fs.readdirSync(pc.home), kind).toEqual([]);
            expect(fs.readdirSync(pc.tmpdir), kind).toEqual([]);
            expect(fs.existsSync('/tmp/mabel-linux-test-evil'), kind).toBe(false);
            fs.rmSync(pc.home, { recursive: true, force: true });
        }
    });

    it('LINUXINSTALL-06, 08: a manifest signed by another key refuses, and nothing is written under the home folder', async () => {
        server.publish(build(VERSION, { manifestSignedBy: otherKey }));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("update-manifest.json isn't signed by the release key");
        expect(run.err).toContain('Nothing was installed.');
        expect(fs.readdirSync(pc.home)).toEqual([]);
        /* only the question whether the user manager answers */
        expect(pc.calls()).toEqual(['--user show-environment']);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it('LINUXINSTALL-07, 08: a changed file refuses end to end', async () => {
        server.publish(
            build(VERSION, {
                tree: folder => write(path.join(folder, 'web/index.html'), '<script>evil</script>'),
            }),
        );
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("web/index.html isn't what the signed manifest says");
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-02: running as root (sudo sh, a root shell) is refused, not noted', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run({ FAKE_UID: '0' });
        expect(run.code).toBe(1);
        expect(run.err).toMatch(/not as root|without sudo/);
        expect(run.err).toContain('Nothing was installed.');
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-02: a systemd user manager that does not answer is refused before any download', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(path.join(pc.state, 'manager-down'), '');
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("systemd's user manager didn't answer");
        expect(run.err).toContain('Nothing was installed.');
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-03: a temporary folder that cannot run programs (noexec) is named as the problem', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(path.join(pc.state, 'noexec'), '');
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain('noexec');
        expect(run.err).toContain('TMPDIR');
        expect(run.err).not.toContain("Node unpacked isn't");
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it('LINUXINSTALL-31: a download bigger than its cap is refused even when curl was told no length', async () => {
        server.publish(build(VERSION));
        server.stream(
            `/raw/refs/tags/v${VERSION}/deploy/linux/node-pin`,
            Buffer.alloc(5_000_001, 97),
        );
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("couldn't download");
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    /* what curl 8.14 leaves of a bigger one, exiting 0, when --retry is on */
    it('LINUXINSTALL-31: a download that reaches its cap is refused: it may be a bigger one cut off', async () => {
        server.publish(build(VERSION));
        server.stream(
            `/raw/refs/tags/v${VERSION}/deploy/linux/node-pin`,
            Buffer.alloc(5_000_000, 97),
        );
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("couldn't download");
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it('LINUXINSTALL-25: a stub cut short in the download runs nothing', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const lines = STUB.split('\n');
        /* half way through, and with only the call to main missing */
        const half = await pc.run({}, [], lines.slice(0, Math.floor(lines.length / 2)).join('\n'));
        expect(half.code).not.toBe(0);
        await pc.run({}, [], lines.slice(0, -3).join('\n'));
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(pc.calls()).toEqual([]);
    });

    it('LINUXINSTALL-08: a check that prints nothing did not run, so the install does not go on', async () => {
        const built = build(VERSION);
        built.tagFiles.set('deploy/linux/verify-release.mjs', Buffer.from('process.exit(0);\n'));
        server.publish(built);
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("didn't say it passed");
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-08: the installer inside the tarball runs after the check in the stub, never before', () => {
        const order = STUB.indexOf('verify-release.mjs" \\');
        expect(order).toBeGreaterThan(-1);
        expect(STUB.indexOf('install-release.sh" --node')).toBeGreaterThan(order);
        expect(STUB).not.toMatch(/openssl|gpg|ssh-keygen/);
    });
});
