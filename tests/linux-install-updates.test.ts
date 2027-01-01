import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { publicKeyText, statementText } from '../tools/update-signing.mjs';
import {
    REPO,
    VERSION,
    NODE_VERSION,
    sha256,
    read,
    write,
    releaseKey,
    tmp,
    build,
    type Pc,
    newPc,
    listing,
    server,
} from './linux-install-rig.js';

/* The one-step Linux install (docs/specs/linux-install.md): updates, reruns and put-backs. */

describe('updates, reruns and what they leave behind', () => {
    const dataOf = (pc: Pc): string => path.join(pc.home, '.local/share/mabel');
    const installed = (pc: Pc): string =>
        fs.readFileSync(path.join(dataOf(pc), '.mabel-version'), 'utf8').trim();
    const leftovers = (pc: Pc): string[] =>
        fs.readdirSync(dataOf(pc)).filter(n => n.startsWith('.new-') || n.startsWith('.old-'));
    const active = (pc: Pc): boolean => fs.existsSync(path.join(pc.state, 'active'));
    const readOnlyFolders = (folder: string): void => {
        for (const rel of ['web/assets', 'web']) fs.chmodSync(path.join(folder, rel), 0o555);
    };

    it('PLUGINS-72: an install made when the tarball held plugins keeps them through an update and a rerun, and says nothing of them', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        /* what an older tarball put in the data folder: two plugins, one with a player's file */
        write(path.join(dataOf(pc), 'plugins/n64/manifest.json'), '{"id":"n64"}');
        write(path.join(dataOf(pc), 'plugins/n64/live.js'), 'old code');
        write(path.join(dataOf(pc), 'plugins/doom/manifest.json'), '{"id":"doom"}');
        server.publish(build('1.3.0'));
        const update = await pc.run();
        expect(update.code, update.err).toBe(0);
        expect(installed(pc)).toBe('1.3.0');
        expect(read(dataOf(pc), 'plugins/n64/manifest.json').toString()).toBe('{"id":"n64"}');
        expect(read(dataOf(pc), 'plugins/n64/live.js').toString()).toBe('old code');
        expect(read(dataOf(pc), 'plugins/doom/manifest.json').toString()).toBe('{"id":"doom"}');
        /* a rerun of the same release sees nothing to change: the folder isn't compared */
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(again.out).toContain('Nothing to change');
        expect(leftovers(pc)).toEqual([]);
    });

    it('LINUXINSTALL-27: a tarball whose folders are read-only (mode 0555) installs and updates, and leaves no temporary folder', async () => {
        const pc = newPc(server);
        for (const version of ['1.2.3', '1.3.0', '1.4.0']) {
            server.publish(build(version, { tree: readOnlyFolders }));
            const run = await pc.run();
            expect(run.code, `${version}: ${run.err}`).toBe(0);
            expect(installed(pc)).toBe(version);
            expect(read(dataOf(pc), 'web/index.html').toString()).toContain(version);
            expect(fs.readdirSync(pc.tmpdir), version).toEqual([]);
            expect(leftovers(pc)).toEqual([]);
            /* the copy is the player's: writable by them, so a later update can replace it */
            expect(fs.statSync(path.join(dataOf(pc), 'web')).mode & 0o200).not.toBe(0);
        }
    });

    it('LINUXINSTALL-27: a copy that fails while a new Node is copied leaves the old install running and untouched', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const nodeBefore = read(dataOf(pc), 'node/.mabel-node-sha256').toString();
        const callsBefore = pc.calls().length;
        server.publish(build('1.3.0', { newNode: true }));
        const run = await pc.run({ FAKE_FAIL_CP: '/node' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('no space left on device');
        expect(installed(pc)).toBe('1.2.3');
        expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain('fake daemon 1.2.3');
        expect(read(dataOf(pc), 'web/index.html').toString()).toContain('1.2.3');
        expect(read(dataOf(pc), 'node/.mabel-node-sha256').toString()).toBe(nodeBefore);
        expect(leftovers(pc)).toEqual([]);
        /* it was never stopped: the new files weren't in place */
        expect(active(pc)).toBe(true);
        expect(
            pc
                .calls()
                .slice(callsBefore)
                .some(c => /stop|restart/.test(c)),
        ).toBe(false);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it('LINUXINSTALL-27: a move that fails half way puts the old install back, and starts it again', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        server.publish(build('1.3.0'));
        const run = await pc.run({ FAKE_FAIL_MV: '.new-*web' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('put back');
        expect(installed(pc)).toBe('1.2.3');
        expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain('fake daemon 1.2.3');
        expect(read(dataOf(pc), 'web/index.html').toString()).toContain('1.2.3');
        expect(leftovers(pc)).toEqual([]);
        expect(active(pc)).toBe(true);
        /* and what it left is a real 1.2.3: running the line again for 1.2.3 changes nothing */
        server.publish(build('1.2.3'));
        const again = await pc.run({ MABEL_VERSION: '1.2.3' });
        expect(again.code, again.err).toBe(0);
        expect(again.out).toContain('already as it should be');
    });

    const strays = (pc: Pc): string[] =>
        ['.local/bin', '.config/systemd/user']
            .flatMap(rel => fs.readdirSync(path.join(pc.home, rel)))
            .filter(n => n.startsWith('.mabel'));
    const stopped = (pc: Pc, before: number): boolean =>
        pc
            .calls()
            .slice(before)
            .some(c => /\bstop\b|restart/.test(c));
    /* 1.2.3 installed, and its command and unit then edited by hand, so the next run must replace both */
    const installedTwo = async (): Promise<Pc> => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        for (const rel of ['.local/bin/mabel', '.config/systemd/user/mabel.service'])
            fs.appendFileSync(path.join(pc.home, rel), '# an edit\n');
        return pc;
    };

    it.each([
        ['the unit folder is read-only', 'unit-folder'],
        ['~/.local/bin/mabel is a folder', 'command-folder'],
        ['a full disk while the command is written', 'full-command'],
    ])(
        'LINUXINSTALL-33: with %s, nothing is stopped or changed, and no copy is left',
        async (_name, how) => {
            const pc = await installedTwo();
            const before = pc.calls().length;
            const command = path.join(pc.home, '.local/bin/mabel');
            const extra: Record<string, string> = {};
            if (how === 'unit-folder')
                fs.chmodSync(path.join(pc.home, '.config/systemd/user'), 0o555);
            if (how === 'command-folder') {
                fs.rmSync(command);
                fs.mkdirSync(command);
            }
            if (how === 'full-command') extra.FAKE_FAIL_CP = 'bin/mabel';
            server.publish(build('1.3.0'));
            const run = await pc.run(extra);
            expect(run.code).toBe(1);
            expect(run.err).toContain('Nothing was changed');
            expect(installed(pc)).toBe('1.2.3');
            expect(read(dataOf(pc), 'web/index.html').toString()).toContain('1.2.3');
            expect(active(pc)).toBe(true);
            expect(stopped(pc, before)).toBe(false);
            expect(leftovers(pc)).toEqual([]);
            expect(fs.readdirSync(dataOf(pc)).filter(n => n.startsWith('.new-'))).toEqual([]);
            expect(strays(pc)).toEqual([]);
        },
    );

    it('LINUXINSTALL-33: a move of the command that fails after the swap puts the old install back, the old command too, and starts it', async () => {
        const pc = await installedTwo();
        const command = path.join(pc.home, '.local/bin/mabel');
        const oldCommand = read(command);
        server.publish(build('1.3.0'));
        const run = await pc.run({ FAKE_FAIL_MV: '.mabel.new-' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('put back');
        expect(run.err).toContain('running again');
        expect(installed(pc)).toBe('1.2.3');
        expect(read(dataOf(pc), 'web/index.html').toString()).toContain('1.2.3');
        expect(read(command).equals(oldCommand)).toBe(true);
        expect(active(pc)).toBe(true);
        expect(leftovers(pc)).toEqual([]);
        expect(strays(pc)).toEqual([]);
    });

    it('LINUXINSTALL-33: a restart that fails after the old was stopped puts the old install back and starts it, and says so', async () => {
        const pc = await installedTwo();
        server.publish(build('1.3.0'));
        write(path.join(pc.state, 'restart-fails-once'), '');
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("couldn't start Mabel");
        expect(run.err).toContain('Mabel is running again');
        expect(installed(pc)).toBe('1.2.3');
        expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain('fake daemon 1.2.3');
        expect(active(pc)).toBe(true);
        expect(leftovers(pc)).toEqual([]);
        /* the next run installs 1.3.0 for real */
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(installed(pc)).toBe('1.3.0');
    });

    it('LINUXINSTALL-33: when the old one will not start either, it says Mabel is stopped', async () => {
        const pc = await installedTwo();
        server.publish(build('1.3.0'));
        write(path.join(pc.state, 'restart-fails'), '');
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain('Mabel is STOPPED');
        expect(installed(pc)).toBe('1.2.3');
        expect(active(pc)).toBe(false);
    });

    it('LINUXINSTALL-34: no temporary copy of the unit is left, and what an interrupted run left is removed', async () => {
        const pc = await installedTwo();
        expect(strays(pc)).toEqual([]);
        const data = dataOf(pc);
        const dead = 2147480000;
        write(path.join(data, `.new-${dead}/web/x`), 'x');
        write(path.join(data, `.old-${dead}/node/x`), 'x');
        fs.chmodSync(path.join(data, `.old-${dead}/node`), 0o555);
        write(path.join(pc.home, `.local/bin/.mabel.new-${dead}`), 'x');
        write(path.join(pc.home, `.config/systemd/user/.mabel.service.desktop-${dead}`), 'x');
        server.publish(build('1.2.3'));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(leftovers(pc)).toEqual([]);
        expect(strays(pc)).toEqual([]);
        expect(run.out).toContain('left by an install that was interrupted');
    });

    it('LINUXINSTALL-35: when the old install cannot be put back, it says so and keeps what is left of it', async () => {
        const pc = await installedTwo();
        server.publish(build('1.3.0'));
        /* the new web/ cannot go in, and the old web/ cannot come back */
        const run = await pc.run({ FAKE_FAIL_MV: 'web /*mabel/web' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('could NOT be fully put back');
        expect(run.err).not.toContain('The old install is put back');
        expect(fs.readdirSync(dataOf(pc)).filter(n => n.startsWith('.old-'))).toHaveLength(1);
    });

    describe('the swap, and what ends it', () => {
        const unitOf = (pc: Pc): string => path.join(pc.home, '.config/systemd/user/mabel.service');

        it('LINUXINSTALL-34: what a killed run left of the old install stays until this run has a new one that answers', async () => {
            const pc = await installedTwo();
            const dead = 2147480000;
            const stale = path.join(dataOf(pc), `.old-${dead}`);
            write(path.join(stale, 'web/index.html'), 'the only copy');
            server.publish(build('1.3.0'));
            const failed = await pc.run({ FAKE_FAIL_CP: 'bin/mabel' });
            expect(failed.code).toBe(1);
            expect(read(stale, 'web/index.html').toString()).toBe('the only copy');
            const run = await pc.run();
            expect(run.code, run.err).toBe(0);
            expect(fs.existsSync(stale)).toBe(false);
        });

        it("LINUXINSTALL-34: a stale copy made by a put-back is removed, a live run's folders are left alone", async () => {
            const pc = await installedTwo();
            const dead = 2147480000;
            const live = spawn('sleep', ['30']);
            try {
                const livePid = live.pid;
                expect(livePid).toBeDefined();
                const mine = [`.new-${livePid}/web/x`, `.old-${livePid}/web/x`];
                for (const rel of mine) write(path.join(dataOf(pc), rel), 'x');
                const strayBack = [
                    path.join(pc.home, `.local/bin/.mabel.back-${dead}`),
                    path.join(pc.home, `.config/systemd/user/.mabel.service.back-${dead}`),
                ];
                for (const file of strayBack) write(file, 'x');
                /* Mabel writes in this folder itself, so a name there isn't this installer's to take */
                const mabels = path.join(dataOf(pc), `installed/.x.back-${dead}`);
                write(mabels, 'x');
                server.publish(build('1.3.0'));
                const run = await pc.run();
                expect(run.code, run.err).toBe(0);
                for (const file of strayBack) expect(fs.existsSync(file)).toBe(false);
                expect(fs.existsSync(mabels)).toBe(true);
                for (const rel of mine)
                    expect(fs.existsSync(path.join(dataOf(pc), rel))).toBe(true);
            } finally {
                live.kill();
            }
        });

        it('LINUXINSTALL-33: a failed move of only the command keeps the version record', async () => {
            const pc = await installedTwo();
            fs.writeFileSync(unitOf(pc), read(pc.home, '.config/systemd/user/mabel.service'));
            server.publish(build('1.2.3'));
            const run = await pc.run({ FAKE_FAIL_MV: '.mabel.new-' });
            expect(run.code).toBe(1);
            expect(installed(pc)).toBe('1.2.3');
            /* so an older release is still refused afterwards */
            server.publish(build('1.0.0'));
            const older = await pc.run();
            expect(older.err).toContain('1.2.3 is installed');
        });

        it('LINUXINSTALL-33: Ctrl-C while the service is being stopped does not leave it stopped', async () => {
            const pc = await installedTwo();
            write(path.join(pc.state, 'int-on-stop'), '');
            server.publish(build('1.3.0'));
            const run = await pc.run();
            expect(run.code, run.err).toBe(0);
            expect(installed(pc)).toBe('1.3.0');
            expect(active(pc)).toBe(true);
        });

        it('LINUXINSTALL-33: an unplanned end after the stop (a closed terminal) puts the old install back and starts it', async () => {
            const pc = await installedTwo();
            const built = build('1.3.0');
            const data = dataOf(pc);
            const installer = path.join(built.dirs.stage, 'mabel-1.3.0/install-release.sh');
            const sha = read(data, 'node/.mabel-node-sha256').toString().trim();
            /* the reader gone after the line that says the new files are in (never a count of lines: the lines before the swap change): the installer's next echo meets SIGPIPE, as on a closed terminal (it ignores the signal itself after the stop) */
            const run = await pc.run(
                {},
                [],
                `sh "${installer}" --node "${path.join(data, 'node')}" --node-sha256 ${sha} < /dev/null | { while read -r line; do case "$line" in *"installed Mabel"*) break ;; esac; done; }\n`,
            );
            expect(run.err).toContain('The old install is put back');
            expect(installed(pc)).toBe('1.2.3');
            expect(read(data, 'web/index.html').toString()).toContain('1.2.3');
            expect(active(pc)).toBe(true);
            expect(leftovers(pc)).toEqual([]);
        });

        it('LINUXINSTALL-33: a service that was not running and a new release that does not answer keep the old install, and say where', async () => {
            const pc = await installedTwo();
            fs.rmSync(path.join(pc.state, 'active'));
            server.publish(
                build('1.3.0', { daemon: '// fake daemon 1.3.0 crashes\nprocess.exit(1)\n' }),
            );
            const run = await pc.run({ MABEL_WAIT_SECONDS: '1' });
            expect(run.code).toBe(1);
            expect(run.err).toContain("didn't answer within 1 seconds");
            const kept = fs.readdirSync(dataOf(pc)).filter(n => n.startsWith('.old-'));
            expect(kept).toHaveLength(1);
            expect(read(dataOf(pc), kept[0] ?? '', 'web/index.html').toString()).toContain('1.2.3');
            expect(run.err).toContain(kept[0] ?? 'no folder');
        });

        it('LINUXINSTALL-38 (c): an update that stopped the service and finds its port taken puts the old install back', async () => {
            const pc = await installedTwo();
            server.publish(build('1.3.0', { daemon: 'process.exit(1)\n' }));
            const holder = net.createServer(socket => socket.end());
            await new Promise<void>(resolve => holder.listen(0, '127.0.0.1', resolve));
            const address = holder.address();
            const port = String(typeof address === 'object' && address !== null ? address.port : 0);
            try {
                const run = await pc.run({ MABEL_PORT: port });
                expect(run.code).toBe(1);
                expect(run.err).toContain(`Another program is using port ${port}`);
                expect(run.out).not.toContain('installed and running');
                expect(installed(pc)).toBe('1.2.3');
            } finally {
                await new Promise<void>(done => holder.close(() => done()));
            }
        });

        it('LINUXINSTALL-33: a stop that fails, with the service still running, never says Mabel is stopped', async () => {
            const pc = await installedTwo();
            write(path.join(pc.state, 'stop-fails'), '');
            write(path.join(pc.state, 'restart-fails'), '');
            server.publish(build('1.3.0'));
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain("couldn't stop Mabel");
            expect(run.err).not.toContain('STOPPED');
            expect(installed(pc)).toBe('1.2.3');
            expect(active(pc)).toBe(true);
        });

        it('LINUXINSTALL-34: a service that was off and a new release that cannot be started keep the old install, and say where', async () => {
            const pc = await installedTwo();
            fs.rmSync(path.join(pc.state, 'active'));
            write(path.join(pc.state, 'restart-fails'), '');
            server.publish(build('1.3.0'));
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain("couldn't start Mabel");
            const kept = fs.readdirSync(dataOf(pc)).filter(n => n.startsWith('.old-'));
            expect(kept).toHaveLength(1);
            expect(read(dataOf(pc), kept[0] ?? '', 'web/index.html').toString()).toContain('1.2.3');
            expect(run.err).toContain(kept[0] ?? 'no folder');
        });

        it('LINUXINSTALL-33: a stop that fails after it took the service down starts Mabel again, and says so', async () => {
            const pc = await installedTwo();
            write(path.join(pc.state, 'stop-fails-down'), '');
            server.publish(build('1.3.0'));
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain("couldn't stop Mabel");
            expect(run.err).toContain('Mabel is running again');
            expect(installed(pc)).toBe('1.2.3');
            expect(active(pc)).toBe(true);
        });

        it('LINUXINSTALL-33: a version record that cannot be moved aside is still there afterwards', async () => {
            const pc = await installedTwo();
            server.publish(build('1.3.0'));
            const run = await pc.run({ FAKE_FAIL_MV: '.mabel-version' });
            expect(run.code).toBe(1);
            expect(run.err).toContain("couldn't move the old version record");
            expect(installed(pc)).toBe('1.2.3');
            expect(read(dataOf(pc), 'web/index.html').toString()).toContain('1.2.3');
        });

        it('LINUXINSTALL-33: a folder that cannot be made (a read-only parent) ends with "Nothing of Mabel was changed"', async () => {
            const pc = newPc(server);
            fs.chmodSync(pc.home, 0o555);
            server.publish(build('1.2.3'));
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain('Nothing of Mabel was changed');
            expect(pc.calls().some(c => /stop|restart/.test(c))).toBe(false);
        });

        it('LINUXINSTALL-33: a restart mark that cannot be written puts the old install back', async () => {
            const pc = await installedTwo();
            fs.mkdirSync(path.join(dataOf(pc), '.restart-needed'));
            server.publish(build('1.3.0'));
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain("couldn't write the restart mark");
            expect(installed(pc)).toBe('1.2.3');
            expect(active(pc)).toBe(true);
        });

        it('LINUXINSTALL-33: a new release that starts but does not answer is replaced by the old one, which is started again', async () => {
            const pc = await installedTwo();
            server.publish(
                build('1.3.0', { daemon: '// fake daemon 1.3.0 crashes\nprocess.exit(1)\n' }),
            );
            const run = await pc.run({ MABEL_WAIT_SECONDS: '1' });
            expect(run.code).toBe(1);
            expect(run.err).toContain("didn't answer within 1 seconds");
            expect(run.err).toContain('Mabel is running again');
            expect(installed(pc)).toBe('1.2.3');
            expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain('fake daemon 1.2.3');
            expect(active(pc)).toBe(true);
            expect(leftovers(pc)).toEqual([]);
        });

        it('LINUXINSTALL-33: a changed unit whose restart fails puts the old unit back and starts Mabel again', async () => {
            const pc = await installedTwo();
            fs.writeFileSync(path.join(pc.home, '.local/bin/mabel'), read(REPO, 'deploy/mabel'), {
                mode: 0o755,
            });
            const oldUnit = read(unitOf(pc));
            server.publish(build('1.2.3'));
            write(path.join(pc.state, 'restart-fails-once'), '');
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain('Mabel is running again');
            expect(read(unitOf(pc)).equals(oldUnit)).toBe(true);
            expect(active(pc)).toBe(true);
            expect(strays(pc)).toEqual([]);
        });

        it('LINUXINSTALL-26: a release whose unit sets the network switch outside its markers is refused before anything is stopped', async () => {
            const pc = await installedTwo();
            const before = pc.calls().length;
            const unmarked = read(REPO, 'deploy/mabel.service')
                .toString()
                .split('\n')
                .filter(line => !line.startsWith('# gaming-pc-only'))
                .join('\n');
            /* the tarball's unit and the tag's copy agree, so the release checks pass and only the installer can refuse */
            const built = build('1.3.0', {
                tree: folder => fs.writeFileSync(path.join(folder, 'mabel.service'), unmarked),
            });
            built.tagFiles.set('deploy/mabel.service', Buffer.from(unmarked));
            server.publish(built);
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain("isn't one a desktop can use");
            expect(installed(pc)).toBe('1.2.3');
            expect(stopped(pc, before)).toBe(false);
            expect(read(unitOf(pc)).toString()).not.toContain('MABEL_NETWORK_ACCESS');
        });
    });

    it('LINUXINSTALL-36: an install by hand, with no version record, is said to be unchecked for age', async () => {
        const pc = await installedTwo();
        fs.rmSync(path.join(dataOf(pc), '.mabel-version'));
        server.publish(build('1.2.3'));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain('no version record');
        expect(run.out).toContain("can't be told");
        /* a normal install says nothing of it */
        const third = await pc.run();
        expect(third.out).not.toContain('no version record');
    });

    it('LINUXINSTALL-28: with the user manager not answering, the installer itself changes nothing', async () => {
        const built = build(VERSION);
        const pc = newPc(server);
        write(path.join(pc.state, 'manager-down'), '');
        const node = path.join(tmp, 'handnode');
        write(path.join(node, 'bin/node'), '#!/bin/sh\necho v24.24.0\n', 0o755);
        const installer = path.join(built.dirs.stage, `mabel-${VERSION}/install-release.sh`);
        const run = await pc.run(
            {},
            [],
            `sh "${installer}" --node "${node}" --node-sha256 ${sha256('x')} < /dev/null\n`,
        );
        expect(run.code).toBe(1);
        expect(run.err).toContain("systemd's user manager didn't answer");
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-28: after a failed daemon-reload, running the line again restarts Mabel and says what it did', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(path.join(pc.state, 'reload-fails'), '');
        const first = await pc.run();
        expect(first.code).toBe(1);
        expect(first.err).toContain('daemon-reload');
        fs.rmSync(path.join(pc.state, 'reload-fails'));
        const before = pc.calls().length;
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(pc.calls().slice(before)).toContain('--user restart mabel.service');
        expect(again.out).not.toContain('Nothing to change');
        expect(again.out).toContain('started Mabel');
        /* and now that it worked, the mark is gone: a third run changes nothing */
        const third = await pc.run();
        expect(third.out).toContain('Nothing to change');
    });

    it('LINUXINSTALL-28: a changed unit whose daemon-reload failed, with the service still running, is restarted by the next run', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const unit = path.join(pc.home, '.config/systemd/user/mabel.service');
        fs.appendFileSync(unit, '# an edit\n');
        write(path.join(pc.state, 'reload-fails'), '');
        expect((await pc.run()).code).toBe(1);
        /* the old Mabel is still the one running: only a restart makes it the new one */
        expect(fs.existsSync(path.join(pc.state, 'active'))).toBe(true);
        fs.rmSync(path.join(pc.state, 'reload-fails'));
        const before = pc.calls().length;
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(pc.calls().slice(before)).toContain('--user restart mabel.service');
        expect(again.out).not.toContain('Nothing to change');
    });

    it('LINUXINSTALL-28: a restart that failed is tried again by the next run, though every file matches', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(path.join(pc.state, 'restart-fails'), '');
        const first = await pc.run();
        expect(first.code).toBe(1);
        expect(first.err).toContain("couldn't start Mabel");
        fs.rmSync(path.join(pc.state, 'restart-fails'));
        const before = pc.calls().length;
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(pc.calls().slice(before)).toContain('--user restart mabel.service');
        expect(again.out).not.toContain('Nothing to change');
    });

    it.each([
        ['web/ deleted', (data: string) => fs.rmSync(path.join(data, 'web'), { recursive: true })],
        [
            'one file of web/ deleted',
            (data: string) => fs.rmSync(path.join(data, 'web/assets/app.js')),
        ],
        ['a file of web/ changed', (data: string) => write(path.join(data, 'web/index.html'), 'x')],
        ['the daemon deleted', (data: string) => fs.rmSync(path.join(data, 'mabel.mjs'))],
        ['Node deleted', (data: string) => fs.rmSync(path.join(data, 'node/bin/node'))],
        [
            'Node replaced',
            (data: string) => write(path.join(data, 'node/bin/node'), '#!/bin/sh\n', 0o755),
        ],
        [
            'the version record deleted',
            (data: string) => fs.rmSync(path.join(data, '.mabel-version')),
        ],
    ])(
        'LINUXINSTALL-28: with %s, the next run puts it right and says so',
        async (_name, damage) => {
            server.publish(build(VERSION));
            const pc = newPc(server);
            expect((await pc.run()).code).toBe(0);
            damage(dataOf(pc));
            const before = pc.calls().length;
            const again = await pc.run();
            expect(again.code, again.err).toBe(0);
            expect(again.out).not.toContain('Nothing to change');
            expect(again.out).toMatch(/installed (Mabel|Node)/);
            expect(read(dataOf(pc), 'web/index.html').toString()).toContain(VERSION);
            expect(read(dataOf(pc), 'web/assets/app.js').toString()).toBe('app');
            expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain(`fake daemon ${VERSION}`);
            expect(read(dataOf(pc), 'node/bin/node').toString()).toContain(NODE_VERSION);
            expect(installed(pc)).toBe(VERSION);
            expect(pc.calls().slice(before)).toContain('--user restart mabel.service');
        },
    );

    it('LINUXINSTALL-29: refuses to go back to an older release unless MABEL_VERSION names it', async () => {
        server.publish(build('2.0.0'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const before = listing(pc.home);
        const callsBefore = pc.calls().length;
        /* "latest" now points at 1.0.0 */
        server.publish(build('1.0.0'));
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain('2.0.0 is installed');
        expect(run.err).toContain('older');
        expect(run.err).toContain('MABEL_VERSION=1.0.0');
        expect(installed(pc)).toBe('2.0.0');
        expect(listing(pc.home)).toEqual(before);
        expect(
            pc
                .calls()
                .slice(callsBefore)
                .some(c => /stop|restart/.test(c)),
        ).toBe(false);

        const asked = await pc.run({ MABEL_VERSION: '1.0.0' });
        expect(asked.code, asked.err).toBe(0);
        expect(asked.out).toContain('Going back from Mabel 2.0.0 to 1.0.0');
        expect(installed(pc)).toBe('1.0.0');
    });

    it('LINUXINSTALL-29: compares release numbers as numbers (1.10.0 is newer than 1.9.0), and installs a newer one', async () => {
        server.publish(build('1.10.0'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        server.publish(build('1.9.0'));
        const older = await pc.run();
        expect(older.code).toBe(1);
        expect(installed(pc)).toBe('1.10.0');
        server.publish(build('1.11.0'));
        expect((await pc.run()).code).toBe(0);
        expect(installed(pc)).toBe('1.11.0');
    });

    it('LINUXINSTALL-30: an old statement with a manifest of the old key does not install when the tag holds a newer one', async () => {
        const newer = statementText(2, publicKeyText(releaseKey), '2027-06-01');
        server.publish(build(VERSION, { tagStatement: newer }));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("older than the tag's serial 2");
        expect(run.err).toContain('Nothing was installed.');
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(pc.calls()).toEqual(['--user show-environment']);
    });

    it('LINUXINSTALL-09: a link at the command or the unit is replaced, never written through', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const victims = [path.join(tmp, 'victim-command'), path.join(tmp, 'victim-unit')];
        for (const victim of victims) write(victim, 'keep me');
        fs.mkdirSync(path.join(pc.home, '.local/bin'), { recursive: true });
        fs.mkdirSync(path.join(pc.home, '.config/systemd/user'), { recursive: true });
        fs.symlinkSync(victims[0], path.join(pc.home, '.local/bin/mabel'));
        fs.symlinkSync(victims[1], path.join(pc.home, '.config/systemd/user/mabel.service'));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        for (const victim of victims) expect(read(victim).toString()).toBe('keep me');
        for (const mine of ['.local/bin/mabel', '.config/systemd/user/mabel.service'])
            expect(fs.lstatSync(path.join(pc.home, mine)).isFile()).toBe(true);
        expect(fs.statSync(path.join(pc.home, '.local/bin/mabel')).mode & 0o111).not.toBe(0);
    });
});
