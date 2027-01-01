import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    build,
    newPc,
    read,
    server,
    sha256,
    tmp,
    UPDATE_UNITS,
    write,
    type Built,
    type Pc,
    STUB,
} from './linux-install-rig.js';

/* The installer stopped half-way (a power cut), two at once, and the updater's own call
 * (docs/specs/linux-install.md, "The installer's own safety"). */

const DATA = '.local/share/mabel';
const dataOf = (pc: Pc): string => path.join(pc.home, DATA);
const markOf = (pc: Pc): string => path.join(dataOf(pc), '.swap/mark');
const recordOf = (pc: Pc): string => path.join(dataOf(pc), 'installed/installed.json');
const installed = (pc: Pc): string => read(dataOf(pc), '.mabel-version').toString().trim();

/* what a player runs: every file and link of the install with its content, without the installer's own
 * hidden ones (the version record is the one that says what is installed) */
function liveFiles(pc: Pc): Record<string, string> {
    const found: Record<string, string> = {};
    const walk = (rel: string): void => {
        for (const entry of fs.readdirSync(path.join(pc.home, rel), { withFileTypes: true })) {
            const at = path.join(rel, entry.name);
            if (entry.name.startsWith('.') && rel !== '' && rel !== '.local') {
                if (entry.name !== '.mabel-version') continue;
            }
            if (entry.isDirectory()) walk(at);
            else if (entry.isSymbolicLink())
                found[at] = `-> ${fs.readlinkSync(path.join(pc.home, at))}`;
            /* each choice has a number of its own, so two runs never write the same file */
            else
                found[at] = sha256(
                    read(pc.home, at)
                        .toString('latin1')
                        .replace(/"installId": "\w+"/, ''),
                );
        }
    };
    walk('');
    return found;
}

const unpackedNode = (built: Built): string => {
    const folder = path.join(tmp, `node-of-${built.version}`);
    fs.mkdirSync(folder, { recursive: true });
    write(`${folder}.tar.gz`, built.nodeTarball);
    execFileSync('tar', ['-xzf', `${folder}.tar.gz`, '--strip-components=1', '-C', folder]);
    return folder;
};

/* the updater's call of a checked release's own installer */
const updateLine = (built: Built, node: string, more = ''): string =>
    `sh "${path.join(built.dirs.stage, `mabel-${built.version}/install-release.sh`)}" --update --node "${node}" --node-sha256 ${built.nodeSha} ${more} < /dev/null\n`;
/* what the next login does when it finds a mark */
const LOGIN = `[ ! -f "$HOME/${DATA}/.swap/mark" ] || sh "$HOME/${DATA}/.swap/install-release.sh" --recover\n`;

/* 1.2.3 in place, and a 1.3.0 that changes every kind of thing an install changes: the program, Node, the
 * command, the units, a launcher, their record, the plugin choice with the daemon's record of it, and how
 * the updates switch starts */
async function readyToUpdate(): Promise<{ pc: Pc; next: Built; update: string }> {
    server.publish(build('1.2.3', { launchers: { 'n64-mabel': '#!/bin/sh\n# 1.2.3\n' } }));
    const pc = newPc(server);
    const first = await pc.run();
    expect(first.code, first.err).toBe(0);
    const units = ['mabel.service', ...UPDATE_UNITS].map(unit => `.config/systemd/user/${unit}`);
    for (const rel of ['.local/bin/mabel', ...units])
        fs.appendFileSync(path.join(pc.home, rel), '# an edit\n');
    write(recordOf(pc), '{"old":"record"}');
    const next = build('1.3.0', {
        newNode: true,
        launchers: { 'n64-mabel': '#!/bin/sh\n# 1.3.0\n' },
    });
    const update = updateLine(next, unpackedNode(next), '--plugins beta-game --no-updates');
    return { pc, next, update };
}

/* the whole home and the fakes' state, put aside and brought back: each stop starts from the same PC */
const keepPc = (pc: Pc): (() => void) => {
    const kept = path.join(tmp, 'kept');
    for (const [from, name] of [
        [pc.home, 'home'],
        [pc.state, 'state'],
    ] as const)
        fs.cpSync(from, path.join(kept, name), { recursive: true, verbatimSymlinks: true });
    return () => {
        for (const [to, name] of [
            [pc.home, 'home'],
            [pc.state, 'state'],
        ] as const) {
            fs.rmSync(to, { recursive: true, force: true });
            fs.cpSync(path.join(kept, name), to, { recursive: true, verbatimSymlinks: true });
        }
    };
};
/* a power cut with every new file in place, as the new Mabel was to start */
async function stoppedAtRestart(pc: Pc, line: string): Promise<void> {
    const cut = path.join(pc.state, 'on-restart');
    write(cut, 'kill -KILL "$PPID"');
    expect((await pc.run({}, [], line)).code).toBe(137);
    fs.rmSync(cut);
    expect(fs.existsSync(markOf(pc))).toBe(true);
}

/* the PC goes off and on again with half of 1.3.0 in: the login puts 1.2.3 back, whole and running */
async function nextLogin(
    pc: Pc,
    stopped: { step: number; old: Record<string, string> },
): Promise<void> {
    const at = `step ${stopped.step}`;
    fs.rmSync(path.join(pc.state, 'active'), { force: true });
    const login = await pc.run({}, [], LOGIN);
    expect(login.code, `${at}: ${login.err}`).toBe(0);
    expect(login.out).toContain('Mabel is running again');
    expect(liveFiles(pc), at).toEqual(stopped.old);
    expect(fs.existsSync(path.join(pc.state, 'active'))).toBe(true);
    expect(fs.existsSync(markOf(pc))).toBe(false);
}

/* not a budget: some eighty installs, one after the other */
const MANY_RUNS_MS = 15 * 60 * 1000;

describe('a run that is stopped half-way', () => {
    it(
        'LINUXINSTALL-54: stopped after any step, the next login finds the old install whole, or the new one',
        { timeout: MANY_RUNS_MS },
        async () => {
            const { pc, update } = await readyToUpdate();
            const old = liveFiles(pc);
            const restore = keepPc(pc);
            const whole = await pc.run({}, [], update);
            expect(whole.code, whole.err).toBe(0);
            const fresh = liveFiles(pc);
            expect(fresh).not.toEqual(old);
            expect(fresh).toHaveProperty([`${DATA}/updates-start-off`]);
            expect(old).not.toHaveProperty([`${DATA}/updates-start-off`]);

            const ended = { withMark: 0, old: 0, new: 0 };
            let stopped = true;
            for (let step = 1; stopped; step++) {
                restore();
                const run = await pc.run({ FAKE_KILL_AT: String(step) }, [], update);
                stopped = run.code === 137;
                expect(run.code, run.err).toBe(stopped ? 137 : 0);
                if (fs.existsSync(markOf(pc))) {
                    ended.withMark++;
                    await nextLogin(pc, { step, old });
                }
                /* with no mark there is no recovery, so it must be running as it is */
                expect(fs.existsSync(path.join(pc.state, 'active')), `step ${step}`).toBe(true);
                const now = liveFiles(pc);
                const isNew = now[`${DATA}/.mabel-version`] === fresh[`${DATA}/.mabel-version`];
                expect(now, `step ${step}`).toEqual(isNew ? fresh : old);
                ended[isNew ? 'new' : 'old']++;
            }
            /* it met each of them: before the mark, with it, and after it went */
            expect(ended.withMark).toBeGreaterThan(40);
            expect(ended.old).toBeGreaterThan(ended.withMark);
            expect(ended.new).toBeGreaterThan(1);
        },
    );

    it(
        'LINUXINSTALL-54: putting the old install back can itself be stopped after any step, and run again',
        { timeout: MANY_RUNS_MS },
        async () => {
            const { pc, update } = await readyToUpdate();
            const old = liveFiles(pc);
            await stoppedAtRestart(pc, update);
            expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain('fake daemon 1.3.0');
            const restoreHalf = keepPc(pc);

            let stops = 0;
            for (let at = 1, stopped = true; stopped; at++) {
                restoreHalf();
                const login = await pc.run({ FAKE_KILL_AT: String(at) }, [], LOGIN);
                stopped = login.code === 137;
                if (stopped) stops++;
                const again = await pc.run({}, [], LOGIN);
                expect(again.code, `step ${at}: ${again.err}`).toBe(0);
                expect(liveFiles(pc), `step ${at}`).toEqual(old);
                expect(fs.existsSync(markOf(pc))).toBe(false);
            }
            expect(stops).toBeGreaterThan(20);
        },
    );

    it('LINUXINSTALL-54: the files are flushed before the mark, the mark before the first move, and all of it before the mark goes', async () => {
        const { pc, update } = await readyToUpdate();
        const syncs = path.join(pc.state, 'syncs');
        fs.rmSync(syncs, { force: true });
        const run = await pc.run({}, [], update);
        expect(run.code, run.err).toBe(0);
        expect(read(syncs).toString().trim().split('\n')).toEqual([
            'no mark, 1.2.3 in place, Mabel running',
            'with the mark, 1.2.3 in place, Mabel running',
            'with the mark, 1.2.3 in place, Mabel stopped',
            'with the mark, 1.2.3 in place, Mabel stopped',
            'with the mark, 1.3.0 in place, Mabel running',
            'no mark, 1.3.0 in place, Mabel running',
        ]);
    });

    it('LINUXINSTALL-54: the next run of the install line puts a stopped one right first, then installs', async () => {
        const { pc, update, next } = await readyToUpdate();
        await stoppedAtRestart(pc, update);
        server.publish(next);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain('was stopped half-way');
        expect(installed(pc)).toBe('1.3.0');
        const left = fs.readdirSync(dataOf(pc)).filter(n => /^\.(new|old|swap)/.test(n));
        expect(left).toEqual([]);
    });

    it('LINUXINSTALL-54: a first install that was stopped leaves no half of one behind', async () => {
        const built = build('1.2.3');
        const pc = newPc(server);
        const line = updateLine(built, unpackedNode(built));
        await stoppedAtRestart(pc, line);
        expect(fs.existsSync(path.join(dataOf(pc), 'web'))).toBe(true);
        const login = await pc.run({}, [], LOGIN);
        expect(login.code, login.err).toBe(14);
        expect(login.err).toContain('first install of Mabel here');
        expect(Object.keys(liveFiles(pc))).toEqual([]);
    });

    it('LINUXINSTALL-72: an old install that cannot be fully put back leaves a note saying what to run, and the next login tries again', async () => {
        const { pc, update } = await readyToUpdate();
        const old = liveFiles(pc);
        /* the new web/ doesn't go in, and the old one doesn't come back */
        const run = await pc.run({ FAKE_FAIL_MV: 'web /*mabel/web' }, [], update);
        expect(run.code).toBe(12);
        const note = path.join(dataOf(pc), 'HOW-TO-REPAIR-MABEL.txt');
        const said = read(note).toString();
        expect(said).toContain('Log out and in again');
        expect(said).toContain('/v1.3.0/deploy/linux/install.sh | sh');
        /* the login after it, with the disk well again */
        const login = await pc.run({}, [], LOGIN);
        expect(login.code, login.err).toBe(0);
        expect(liveFiles(pc)).toEqual(old);
        expect(fs.existsSync(note)).toBe(false);
    });

    it('LINUXINSTALL-72: while it still cannot be put back, each login tries, and the install line goes in over it', async () => {
        const { pc, update, next } = await readyToUpdate();
        const stuck = { FAKE_FAIL_MV: 'web /*mabel/web' };
        expect((await pc.run(stuck, [], update)).code).toBe(12);
        const login = await pc.run(stuck, [], LOGIN);
        expect(login.code).toBe(12);
        expect(fs.existsSync(markOf(pc))).toBe(true);
        expect(fs.readdirSync(dataOf(pc)).some(n => n.startsWith('.old-'))).toBe(true);
        server.publish(next);
        /* only the recovery is refused: this run puts nothing back */
        const run = await pc.run({ FAKE_FAIL_MV: '.old-*web /*mabel/web' });
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain("couldn't be put back whole");
        expect(installed(pc)).toBe('1.3.0');
        expect(fs.existsSync(path.join(dataOf(pc), 'HOW-TO-REPAIR-MABEL.txt'))).toBe(false);
    });
});

describe('a run that a signal or a full disk ends', () => {
    it.each(['TERM', 'INT', 'HUP'])(
        'LINUXINSTALL-54: %s while the finished swap is flushed changes nothing: the release stays, and so does no mark',
        async signal => {
            const { pc, update } = await readyToUpdate();
            write(
                path.join(pc.state, 'on-sync'),
                `[ "$version" != 1.3.0 ] || kill -${signal} "$PPID"`,
            );
            const run = await pc.run({}, [], update);
            expect(run.code, run.err).toBe(0);
            expect(fs.existsSync(markOf(pc))).toBe(false);
            expect(installed(pc)).toBe('1.3.0');
            fs.rmSync(path.join(pc.state, 'on-sync'));
            const stops = pc.calls().filter(call => call.includes('stop')).length;
            expect((await pc.run({}, [], LOGIN)).code).toBe(0);
            expect(pc.calls().filter(call => call.includes('stop'))).toHaveLength(stops);
        },
    );

    it('LINUXINSTALL-57: every other end of the updater’s call has a code of its own list', async () => {
        const { pc, update } = await readyToUpdate();
        const old = liveFiles(pc);
        const restore = keepPc(pc);
        const noRoom = await pc.run({ TMPDIR: path.join(tmp, 'not-there') }, [], update);
        expect(noRoom.code).toBe(10);
        expect(noRoom.err).toContain('Nothing was changed');
        /* before the swap: the mark that says Mabel is about to be stopped can't be written */
        for (const refused of [{ FAKE_FAIL_CP: 'installer.new' }, { FAKE_FAIL_MV: 'mark.new' }]) {
            restore();
            write(path.join(dataOf(pc), '.swap/mark.new/left-there'), '');
            const run = await pc.run(refused, [], update);
            expect(run.code, run.err).toBe(10);
            expect(run.err).toContain("couldn't write down what the swap changes");
            expect(liveFiles(pc)).toEqual(old);
            expect(pc.calls()).not.toContain('--user stop mabel.service');
        }
        restore();
        write(path.join(pc.state, 'on-sync'), 'kill -TERM "$PPID"');
        expect((await pc.run({}, [], update)).code).toBe(0);
    });

    it('LINUXINSTALL-57: a signal before the swap ends with code 10', async () => {
        const { pc, next } = await readyToUpdate();
        const line = updateLine(next, unpackedNode(next));
        /* the installer's first question to systemd, before anything is touched */
        write(path.join(pc.state, 'on-show'), 'kill -TERM "$PPID"');
        const run = await pc.run({}, [], line);
        expect(run.code).toBe(10);
        expect(installed(pc)).toBe('1.2.3');
    });
});

describe('a small file that stays behind', () => {
    it('LINUXINSTALL-72: Mabel runs when only its command could not be put back, and nothing is asked of what is back already', async () => {
        const { pc } = await readyToUpdate();
        const old = liveFiles(pc);
        const bin = path.join(pc.home, '.local/bin');
        const command = read(bin, 'mabel');
        const next = build('1.4.0', { daemon: 'process.exit(1)\n' });
        const run = await pc.run(
            { MABEL_WAIT_SECONDS: '1', FAKE_FAIL_CP: 'bin/.mabel.back' },
            [],
            updateLine(next, unpackedNode(next)),
        );
        expect(run.code, run.err).toBe(12);
        expect(run.err).not.toContain('Mabel is STOPPED');
        expect(installed(pc)).toBe('1.2.3');
        expect(fs.existsSync(path.join(pc.state, 'active'))).toBe(true);
        expect(fs.existsSync(markOf(pc))).toBe(true);

        /* put back by hand, in a folder that can't be written to: the login has nothing to copy there */
        fs.writeFileSync(path.join(bin, 'mabel'), command);
        fs.chmodSync(bin, 0o555);
        try {
            const login = await pc.run({}, [], LOGIN);
            expect(login.code, login.err).toBe(0);
        } finally {
            fs.chmodSync(bin, 0o755);
        }
        expect(liveFiles(pc)).toEqual(old);
        expect(fs.existsSync(markOf(pc))).toBe(false);
    });

    it('LINUXINSTALL-72: a plugin added after such a run is never lost: Mabel waits for the login when its record is to be put back', async () => {
        const { pc } = await readyToUpdate();
        const next = build('1.4.0', { daemon: 'process.exit(1)\n' });
        const run = await pc.run(
            { MABEL_WAIT_SECONDS: '1', FAKE_FAIL_CP: 'bin/.mabel.back' },
            [],
            updateLine(next, unpackedNode(next), '--plugins beta-game'),
        );
        expect(run.code, run.err).toBe(12);
        expect(run.err).toContain('Mabel is STOPPED');
        const active = path.join(pc.state, 'active');
        /* what the player does then, which only a running Mabel can take */
        const addPlugin = (): boolean => {
            if (!fs.existsSync(active)) return false;
            write(recordOf(pc), 'before+added');
            return true;
        };
        expect(addPlugin()).toBe(false);
        const login = await pc.run({}, [], LOGIN);
        expect(login.code, login.err).toBe(0);
        expect(addPlugin()).toBe(true);
        expect((await pc.run({}, [], LOGIN)).code).toBe(0);
        expect(read(recordOf(pc)).toString()).toBe('before+added');
    });

    it('LINUXINSTALL-57: a mark that stays after a good update ends with code 0: the release is in and answers', async () => {
        const { pc, update } = await readyToUpdate();
        write(path.join(pc.state, 'on-sync'), '[ "$version" != 1.3.0 ] || exit 1');
        const run = await pc.run({}, [], update);
        expect(run.code, run.err).toBe(0);
        expect(run.err).toContain('Mabel 1.3.0 is installed and running, but');
        expect(installed(pc)).toBe('1.3.0');
        expect(fs.existsSync(path.join(pc.state, 'active'))).toBe(true);
    });
});

describe('which Mabel answers in the end', () => {
    it('LINUXINSTALL-57: a release that takes the question and never answers it is put back in time', async () => {
        const { pc } = await readyToUpdate();
        const old = liveFiles(pc);
        const hangs = build('1.4.0', {
            daemon: "if (process.argv[2] === 'status') setInterval(() => {}, 1000);\n",
        });
        const run = await pc.run(
            { MABEL_WAIT_SECONDS: '1' },
            [],
            updateLine(hangs, unpackedNode(hangs)),
        );
        expect(run.code, run.err).toBe(16);
        expect(liveFiles(pc)).toEqual(old);
    });

    it('LINUXINSTALL-57: Mabel is asked on the port its service is set to', async () => {
        const { pc } = await readyToUpdate();
        const onlyThere = build('1.4.0', {
            daemon: "if (process.argv[2] === 'status') process.exit(process.env.MABEL_PORT === '4444' ? 0 : 1);\n",
        });
        const line = updateLine(onlyThere, unpackedNode(onlyThere));
        expect((await pc.run({ MABEL_WAIT_SECONDS: '1' }, [], line)).code).toBe(16);
        write(
            path.join(pc.state, 'service-environment'),
            'MABEL_PORT=4310 OTHER=x MABEL_PORT=4444\n',
        );
        const run = await pc.run({ MABEL_WAIT_SECONDS: '1' }, [], line);
        expect(run.code, run.err).toBe(0);
    });

    it('LINUXINSTALL-73: a put back brings the old updates-start-off back, its time too, so Mabel obeys nothing again', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--no-updates'])).code).toBe(0);
        const file = path.join(pc.home, DATA, 'updates-start-off');
        const old = new Date('2026-06-01T12:00:00Z');
        fs.utimesSync(file, old, old);
        const silent = build('1.4.0', { daemon: 'process.exit(1)\n' });
        const line = updateLine(silent, unpackedNode(silent), '--no-updates');
        const run = await pc.run({ MABEL_WAIT_SECONDS: '1' }, [], line);
        expect(run.code, run.err).toBe(16);
        expect(fs.lstatSync(file).mtimeMs).toBe(old.getTime());
    });

    it('LINUXINSTALL-57: the same version, in and not answering, ends with code 14', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const silent = build('1.4.0', { daemon: 'process.exit(1)\n' });
        server.publish(silent);
        /* by hand, with Mabel not running: the release goes in and stays, and doesn't answer */
        fs.rmSync(path.join(pc.state, 'active'));
        expect((await pc.run({ MABEL_WAIT_SECONDS: '1' })).code).toBe(1);
        expect(installed(pc)).toBe('1.4.0');
        const run = await pc.run(
            { MABEL_WAIT_SECONDS: '1' },
            [],
            updateLine(silent, unpackedNode(silent)),
        );
        expect(run.code, run.err).toBe(14);
    });

    it('LINUXINSTALL-57: an old install that is back and does not answer ends with code 14, by the update and by a login', async () => {
        const { pc, update } = await readyToUpdate();
        const old = liveFiles(pc);
        const restore = keepPc(pc);
        write(path.join(pc.state, 'restart-fails'), '');
        const run = await pc.run({}, [], update);
        expect(run.code, run.err).toBe(14);
        expect(run.err).toContain("the old one wouldn't start either");
        expect(liveFiles(pc)).toEqual(old);
        restore();
        await stoppedAtRestart(pc, update);
        write(path.join(pc.state, 'restart-fails'), '');
        const login = await pc.run({}, [], LOGIN);
        expect(login.code).toBe(14);
        expect(liveFiles(pc)).toEqual(old);
        expect(fs.existsSync(markOf(pc))).toBe(false);
    });

    it('LINUXINSTALL-54: nothing to put right is said, with code 10', async () => {
        const { pc, next } = await readyToUpdate();
        const installer = path.join(next.dirs.stage, 'mabel-1.3.0/install-release.sh');
        const run = await pc.run({}, [], `sh "${installer}" --recover\n`);
        expect(run.code).toBe(10);
        expect(run.out).toContain('nothing to put right');
    });

    it('LINUXINSTALL-54: a Mabel that will not stop is not replaced', async () => {
        const { pc, update } = await readyToUpdate();
        const old = liveFiles(pc);
        write(path.join(pc.state, 'stop-fails'), '');
        const run = await pc.run({}, [], update);
        expect(run.code, run.err).toBe(10);
        expect(run.err).toContain("couldn't stop Mabel");
        expect(liveFiles(pc)).toEqual(old);
        expect(fs.existsSync(path.join(pc.state, 'active'))).toBe(true);
        expect(fs.existsSync(markOf(pc))).toBe(false);
        /* nor does a login put files back under one */
        fs.rmSync(path.join(pc.state, 'stop-fails'));
        await stoppedAtRestart(pc, update);
        const half = liveFiles(pc);
        write(path.join(pc.state, 'active'), '');
        write(path.join(pc.state, 'stop-fails'), '');
        expect((await pc.run({}, [], LOGIN)).code).toBe(12);
        expect(fs.existsSync(markOf(pc))).toBe(true);
        expect(half).toEqual(
            Object.fromEntries(
                Object.entries(liveFiles(pc)).filter(
                    ([file]) => !file.endsWith('REPAIR-MABEL.txt'),
                ),
            ),
        );
    });
});

describe('a mark whose old install cannot be read', () => {
    const noOld = (pc: Pc): void => {
        for (const name of fs.readdirSync(dataOf(pc)))
            if (name.startsWith('.old-'))
                fs.rmSync(path.join(dataOf(pc), name), { recursive: true });
    };

    it('LINUXINSTALL-54: with the old install gone, a whole one that answers stays and is never stopped', async () => {
        const { pc, update } = await readyToUpdate();
        await stoppedAtRestart(pc, update);
        noOld(pc);
        write(path.join(pc.state, 'active'), '');
        const before = pc.calls().length;
        const login = await pc.run({}, [], LOGIN);
        expect(login.code, login.err).toBe(0);
        expect(pc.calls().slice(before).join()).not.toMatch(/stop|restart/);
        expect(installed(pc)).toBe('1.3.0');
        expect(fs.existsSync(markOf(pc))).toBe(false);
    });

    it('LINUXINSTALL-72: with the old install gone and half of one in, it says so, and the install line makes it whole', async () => {
        const { pc, update } = await readyToUpdate();
        await stoppedAtRestart(pc, update);
        noOld(pc);
        fs.rmSync(path.join(dataOf(pc), '.mabel-version'));
        fs.rmSync(path.join(dataOf(pc), 'web'), { recursive: true });
        const login = await pc.run({}, [], LOGIN);
        expect(login.code).toBe(12);
        expect(login.err).toContain('Nothing is left of the version before');
        /* an update that fails over it puts nothing back, and says the same */
        const broken = build('1.4.0', { daemon: 'process.exit(1)\n' });
        const failed = await pc.run(
            { MABEL_WAIT_SECONDS: '1' },
            [],
            updateLine(broken, unpackedNode(broken)),
        );
        expect(failed.code, failed.err).toBe(12);
        expect(fs.existsSync(markOf(pc))).toBe(true);
        server.publish(build('1.5.0'));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(installed(pc)).toBe('1.5.0');
        expect(fs.existsSync(markOf(pc))).toBe(false);
        expect(fs.existsSync(path.join(dataOf(pc), 'HOW-TO-REPAIR-MABEL.txt'))).toBe(false);
    });

    it('LINUXINSTALL-54: a mark that was cut short moves nothing and stops nothing', async () => {
        const { pc, update } = await readyToUpdate();
        await stoppedAtRestart(pc, update);
        write(path.join(pc.state, 'active'), '');
        const whole = read(markOf(pc)).toString();
        write(markOf(pc), whole.slice(0, whole.indexOf('moved had web')));
        const before = pc.calls().length;
        const half = liveFiles(pc);
        const login = await pc.run({}, [], LOGIN);
        expect(login.code).toBe(12);
        expect(login.err).toContain('cut short');
        expect(liveFiles(pc)).toEqual(half);
        expect(pc.calls().slice(before)).toEqual([]);
    });
});

/* whole installs, each asking Mabel many times: room for a loaded machine, not a budget */
describe('a slow start is not a failed one', { timeout: 120_000 }, () => {
    /* a clock that only the installer's own sleeps move, five seconds each: nothing is sat through */
    const START = 1000;
    const clockOf = (pc: Pc) => {
        const file = path.join(pc.state, 'uptime');
        write(file, `${START}\n`);
        return {
            env: {
                MABEL_WAIT_SECONDS: undefined,
                MABEL_UPTIME_FILE: file,
                FAKE_SLEEP_IS: '5',
            },
            waited: () => Number(read(file).toString()) - START,
            /* answers once `seconds` have been slept */
            answersAfter: (seconds: number) =>
                `import fs from 'node:fs';\nif (process.argv[2] === 'status') process.exit(Number(fs.readFileSync(${JSON.stringify(file)}, 'utf8')) >= ${START + seconds} ? 0 : 1);\n`,
        };
    };
    const NEVER = 1_000_000;
    /* what systemd says of the service after each sleep; it stays at the last */
    const serviceAfterSleeps = (pc: Pc, states: readonly string[]) => {
        states.forEach((state, at) => write(path.join(pc.state, `service-${at + 1}`), state));
        write(
            path.join(pc.state, 'on-sleep'),
            `slept=$(cat "$FAKE_STATE/slept" 2> /dev/null || echo 0); slept=$((slept + 1)); echo "$slept" > "$FAKE_STATE/slept"\n[ ! -f "$FAKE_STATE/service-$slept" ] || cp "$FAKE_STATE/service-$slept" "$FAKE_STATE/service-state"\n`,
        );
    };
    const runs = (restarts: number) =>
        `ActiveState=active\nSubState=running\nNRestarts=${restarts}\n`;
    const ended = (restarts: number) =>
        `ActiveState=activating\nSubState=auto-restart\nNRestarts=${restarts}\n`;

    it('LINUXINSTALL-11, 57: one that needs 90 s to answer is installed', async () => {
        const { pc } = await readyToUpdate();
        const clock = clockOf(pc);
        const slow = build('1.4.0', { daemon: clock.answersAfter(90) });
        const run = await pc.run(clock.env, [], updateLine(slow, unpackedNode(slow)));
        expect(run.code, run.err).toBe(0);
        expect(installed(pc)).toBe('1.4.0');
        expect(clock.waited()).toBe(90);
    });

    it('LINUXINSTALL-57: one that runs and never answers is put back after 180 s, with code 16', async () => {
        const { pc } = await readyToUpdate();
        const old = liveFiles(pc);
        const clock = clockOf(pc);
        const hangs = build('1.4.0', { daemon: clock.answersAfter(NEVER) });
        const run = await pc.run(clock.env, [], updateLine(hangs, unpackedNode(hangs)));
        expect(run.code, run.err).toBe(16);
        expect(run.err).toContain("didn't answer within 180 seconds");
        expect(clock.waited()).toBe(180);
        expect(liveFiles(pc)).toEqual(old);
    });

    it('LINUXINSTALL-57: one that ends each time it is started is put back long before, with code 15', async () => {
        const { pc } = await readyToUpdate();
        const old = liveFiles(pc);
        const clock = clockOf(pc);
        serviceAfterSleeps(pc, [ended(0), runs(1), ended(1)]);
        const crashes = build('1.4.0', { daemon: clock.answersAfter(NEVER) });
        const run = await pc.run(clock.env, [], updateLine(crashes, unpackedNode(crashes)));
        expect(run.code, run.err).toBe(15);
        expect(run.err).toContain('ended by itself each time it was started');
        /* the third sleep is the second end, and the look after a fourth says so again */
        expect(clock.waited()).toBe(20);
        expect(liveFiles(pc)).toEqual(old);
    });

    it('LINUXINSTALL-57: one that systemd leaves down is put back at the second look, and it says so', async () => {
        const { pc } = await readyToUpdate();
        const clock = clockOf(pc);
        write(
            path.join(pc.state, 'on-restart'),
            `printf 'ActiveState=failed\\nSubState=failed\\nNRestarts=0\\n' > "$FAKE_STATE/service-state"\n`,
        );
        const down = build('1.4.0', { daemon: clock.answersAfter(NEVER) });
        const run = await pc.run(clock.env, [], updateLine(down, unpackedNode(down)));
        expect(run.code, run.err).toBe(15);
        expect(run.err).toContain('ended, and systemd left it down');
        expect(run.err).not.toContain('each time it was started');
        expect(clock.waited()).toBe(5);
    });

    const state = (active: string, sub: string, restarts: number) =>
        `ActiveState=${active}\nSubState=${sub}\nNRestarts=${restarts}\n`;
    it.each([
        ['', [ended(0), runs(1)]],
        [', as its restart is queued', [ended(0), state('activating', 'auto-restart-queued', 1)]],
        [
            ', read as ended twice for a moment (systemd before 254)',
            [ended(0), ended(1), state('activating', 'start', 1), runs(1)],
        ],
        [
            ', read as down for a moment (systemd before 254)',
            [ended(0), state('inactive', 'dead', 1), runs(1)],
        ],
    ])(
        'LINUXINSTALL-57: one that ended once and answers on its second start is installed%s',
        async (_when, states) => {
            const { pc } = await readyToUpdate();
            const clock = clockOf(pc);
            serviceAfterSleeps(pc, states);
            const second = build('1.4.0', { daemon: clock.answersAfter(30) });
            const run = await pc.run(clock.env, [], updateLine(second, unpackedNode(second)));
            expect(run.code, run.err).toBe(0);
            expect(installed(pc)).toBe('1.4.0');
        },
    );

    it('LINUXINSTALL-57: the restarts counted before this start are not ends of the new one', async () => {
        const { pc } = await readyToUpdate();
        const clock = clockOf(pc);
        write(path.join(pc.state, 'service-state'), runs(6));
        serviceAfterSleeps(pc, [ended(6), runs(7)]);
        const second = build('1.4.0', { daemon: clock.answersAfter(30) });
        const run = await pc.run(clock.env, [], updateLine(second, unpackedNode(second)));
        expect(run.code, run.err).toBe(0);
        expect(installed(pc)).toBe('1.4.0');
    });

    it('LINUXINSTALL-57: rounds that are only slow, 40 s each, still come to an end', async () => {
        const { pc } = await readyToUpdate();
        const clock = clockOf(pc);
        /* 10 s of each round are given back: were it all 40, the wait would go on until this answers */
        const late = build('1.4.0', { daemon: clock.answersAfter(600) });
        const env = { ...clock.env, FAKE_SLEEP_IS: '40' };
        const run = await pc.run(env, [], updateLine(late, unpackedNode(late)));
        expect(run.code, run.err).toBe(16);
        expect(clock.waited()).toBe(240);
    });

    /* the last question is asked after the 36th sleep of 5 s */
    it.each([
        ['and still there at a second look is an end', [state('failed', 'failed', 0)], 15],
        ['and gone at a second look is none', [state('inactive', 'dead', 1), runs(1)], 16],
    ])(
        'LINUXINSTALL-57: an end first seen at the last question, %s',
        async (_what, states, code) => {
            const { pc } = await readyToUpdate();
            const clock = clockOf(pc);
            serviceAfterSleeps(pc, [...Array.from({ length: 35 }, () => runs(0)), ...states]);
            const silent = build('1.4.0', { daemon: clock.answersAfter(NEVER) });
            const run = await pc.run(clock.env, [], updateLine(silent, unpackedNode(silent)));
            expect(run.code, run.err).toBe(code);
            expect(clock.waited()).toBe(185);
        },
    );

    describe('on a PC that is put to sleep 30 s into the wait', () => {
        const HOUR_S = 3600;
        const sleepsAnHour = (pc: Pc) =>
            write(
                path.join(pc.state, 'on-sleep'),
                `if [ "$up" -eq ${START + 25} ]; then echo "$((up + 5 + ${HOUR_S}))" > "$FAKE_STATE/uptime"; fi\n`,
            );

        it('LINUXINSTALL-11, 57: one that needs 30 s more once awake is installed', async () => {
            const { pc } = await readyToUpdate();
            const clock = clockOf(pc);
            sleepsAnHour(pc);
            const slow = build('1.4.0', { daemon: clock.answersAfter(HOUR_S + 60) });
            const run = await pc.run(clock.env, [], updateLine(slow, unpackedNode(slow)));
            expect(run.code, run.err).toBe(0);
            expect(installed(pc)).toBe('1.4.0');
        });

        it('LINUXINSTALL-57: one that never answers is still put back', async () => {
            const { pc } = await readyToUpdate();
            const clock = clockOf(pc);
            sleepsAnHour(pc);
            const hangs = build('1.4.0', { daemon: clock.answersAfter(NEVER) });
            const run = await pc.run(clock.env, [], updateLine(hangs, unpackedNode(hangs)));
            expect(run.code, run.err).toBe(16);
            /* awake for its 180 s, less at most the one round the sleep fell in */
            expect(clock.waited()).toBeLessThanOrEqual(HOUR_S + 180);
            expect(clock.waited()).toBeGreaterThanOrEqual(HOUR_S + 150);
        });
    });

    it('LINUXINSTALL-11: by hand, a first install that keeps ending says so, and where the log is', async () => {
        const pc = newPc(server);
        const clock = clockOf(pc);
        server.publish(build('1.4.0', { daemon: clock.answersAfter(NEVER) }));
        serviceAfterSleeps(pc, [ended(0), runs(1), ended(1)]);
        const run = await pc.run(clock.env);
        expect(run.code).toBe(1);
        expect(run.err).toContain('ended by itself each time it was started');
        expect(run.err).toContain('journalctl --user -u mabel');
    });
});

describe('a second failure after one that could not be put back', () => {
    const STUCK = { FAKE_FAIL_MV: 'web /*mabel/web' };
    const note = (pc: Pc): string => path.join(dataOf(pc), 'HOW-TO-REPAIR-MABEL.txt');
    const broken = (): Built => build('1.4.0', { daemon: 'process.exit(1)\n' });
    const firstLine = (pc: Pc): string => read(markOf(pc)).toString().split('\n')[0] ?? '';

    it('LINUXINSTALL-72: a release that fails over a half still has the first old install to put back', async () => {
        const { pc, update } = await readyToUpdate();
        const old = liveFiles(pc);
        expect((await pc.run(STUCK, [], update)).code).toBe(12);
        const [, , folder] = firstLine(pc).split(' ');
        const next = broken();
        const line = updateLine(next, unpackedNode(next));
        /* the recovery is still refused, and so is putting back after this release */
        const again = await pc.run(
            { MABEL_WAIT_SECONDS: '1', FAKE_FAIL_MV: '.old-*web /*mabel/web' },
            [],
            line,
        );
        expect(again.code, again.err).toBe(12);
        expect(fs.existsSync(note(pc))).toBe(true);
        expect(firstLine(pc)).toBe(`mabel-swap 1 ${folder} 1.4.0`);
        /* with the disk well again, the login brings the first one back, whole */
        const login = await pc.run({}, [], LOGIN);
        expect(login.code, login.err).toBe(0);
        expect(liveFiles(pc)).toEqual(old);
        expect(fs.existsSync(note(pc))).toBe(false);
    });

    it('LINUXINSTALL-57, 72: a run over a half that changes nothing says the half is still there', async () => {
        const { pc, update } = await readyToUpdate();
        expect((await pc.run(STUCK, [], update)).code).toBe(12);
        const full = { FAKE_FAIL_MV: '.old-*web /*mabel/web', FAKE_FAIL_CP: '/web ' };
        const again = await pc.run(full, [], update);
        expect(again.code, again.err).toBe(12);
        expect(again.err).toContain('Nothing was changed');
        expect(fs.existsSync(note(pc))).toBe(true);
    });

    it(
        'LINUXINSTALL-54, 72: a run over a half, stopped after any step, still leaves the first old install to the login',
        { timeout: MANY_RUNS_MS },
        async () => {
            const { pc, update } = await readyToUpdate();
            const old = liveFiles(pc);
            expect((await pc.run(STUCK, [], update)).code).toBe(12);
            const restore = keepPc(pc);
            const line = update;
            const stillStuck = { FAKE_FAIL_MV: '.old-*web /*mabel/web' };
            let stops = 0;
            for (let at = 1, stopped = true; stopped; at++) {
                restore();
                const run = await pc.run({ ...stillStuck, FAKE_KILL_AT: String(at) }, [], line);
                /* the run's own recovery can be what was stopped: then the run itself goes on */
                stopped = Number(read(pc.state, 'steps').toString()) >= at;
                expect([0, stopped ? 137 : 0], run.err).toContain(run.code);
                if (stopped) stops++;
                if (fs.existsSync(markOf(pc))) await nextLogin(pc, { step: at, old });
                const version = installed(pc);
                expect(version === '1.3.0' || stopped, `step ${at}`).toBe(true);
                expect(fs.existsSync(path.join(dataOf(pc), 'web')), `step ${at}`).toBe(true);
            }
            expect(stops).toBeGreaterThan(40);
        },
    );
});

describe('what is copied from the old install', () => {
    it('LINUXINSTALL-55: a plugin record that is not a plain file is named, and nothing is changed', async () => {
        const { pc, update } = await readyToUpdate();
        const elsewhere = path.join(tmp, 'elsewhere');
        write(elsewhere, 'not a record');
        fs.rmSync(recordOf(pc));
        fs.symlinkSync(elsewhere, recordOf(pc));
        const old = liveFiles(pc);
        const before = pc.calls().length;
        const run = await pc.run({}, [], update);
        expect(run.code).toBe(10);
        expect(run.err).toContain('installed.json is not a plain file');
        expect(run.err).toContain('Nothing was changed');
        expect(liveFiles(pc)).toEqual(old);
        expect(pc.calls().slice(before)).not.toContain('--user stop mabel.service');
    });

    it('LINUXINSTALL-55: one that stops being a plain file as Mabel stops is not copied, and the old install runs on', async () => {
        const { pc, update } = await readyToUpdate();
        const elsewhere = path.join(tmp, 'elsewhere');
        write(elsewhere, 'not a record');
        write(
            path.join(pc.state, 'on-stop'),
            `rm -f "${recordOf(pc)}"; ln -s "${elsewhere}" "${recordOf(pc)}"`,
        );
        const run = await pc.run({}, [], update);
        expect(run.code).toBe(11);
        expect(run.err).toContain("couldn't keep the old plugin record");
        expect(installed(pc)).toBe('1.2.3');
        expect(fs.readlinkSync(recordOf(pc))).toBe(elsewhere);
        expect(read(elsewhere).toString()).toBe('not a record');
    });

    it.each([
        ['a file', 'elsewhere.json'],
        ['a folder', ''],
    ])(
        'LINUXINSTALL-55: the record put back is a plain file, with a link to %s in its place, and nothing is written elsewhere',
        async (_to, name) => {
            const { pc, next } = await readyToUpdate();
            const folder = path.join(tmp, 'elsewhere');
            write(path.join(folder, 'elsewhere.json'), 'somebody else’s');
            const elsewhere = path.join(folder, name);
            /* the new Mabel starts, leaves a link where its record is, and never answers */
            const broken = path.join(next.dirs.stage, 'mabel-1.3.0/mabel.mjs');
            write(
                broken,
                `// fake daemon 1.3.0\nimport fs from 'node:fs';\nif (process.argv[2] === 'status') {\n  const at = ${JSON.stringify(recordOf(pc))};\n  fs.rmSync(at, { force: true });\n  fs.symlinkSync(${JSON.stringify(elsewhere)}, at);\n  process.exit(1);\n}\n`,
            );
            const run = await pc.run(
                { MABEL_WAIT_SECONDS: '1' },
                [],
                updateLine(next, unpackedNode(next), '--plugins beta-game'),
            );
            expect(run.code, run.err).toBe(16);
            expect(fs.lstatSync(recordOf(pc)).isFile()).toBe(true);
            expect(read(recordOf(pc)).toString()).toBe('{"old":"record"}');
            expect(fs.readdirSync(folder)).toEqual(['elsewhere.json']);
            expect(read(folder, 'elsewhere.json').toString()).toBe('somebody else’s');
        },
    );
});

describe('one run at a time', () => {
    it('LINUXINSTALL-56: a second run says another is running and changes nothing; a killed one holds nothing', async () => {
        const { pc, update } = await readyToUpdate();
        const old = liveFiles(pc);
        const held = path.join(tmp, 'held');
        /* another run, as the lock sees it: a shell that holds it until its input ends */
        const holder = spawn(
            'sh',
            [
                '-c',
                `exec 9>> "${path.join(dataOf(pc), '.install-lock')}"; "$1" -n 9 && : > "${held}"; read -r _`,
                'sh',
                path.join(tmp, 'pc-bin/flock'),
            ],
            { stdio: ['pipe', 'ignore', 'inherit'] },
        );
        try {
            await expect.poll(() => fs.existsSync(held), { timeout: 20_000 }).toBe(true);
            const busy = await pc.run({}, [], update);
            expect(busy.code).toBe(13);
            expect(busy.err).toContain('another install of Mabel is running');
            expect(busy.err).toContain('Nothing was changed');
            expect(liveFiles(pc)).toEqual(old);
            /* by hand too, with the code a failed install always had */
            const byHand = await pc.run();
            expect(byHand.code).toBe(1);
            expect(byHand.err).toContain('another install of Mabel is running');
        } finally {
            const gone = new Promise(resolve => holder.on('close', resolve));
            holder.kill('SIGKILL');
            await gone;
        }
        const run = await pc.run({}, [], update);
        expect(run.code, run.err).toBe(0);
    });

    it('LINUXINSTALL-56: a recovery beside a run that is still at it leaves that run’s swap alone', async () => {
        const { pc, update } = await readyToUpdate();
        /* the new Mabel's first answer waits for the recovery to have been tried */
        const tried = path.join(tmp, 'tried');
        write(
            path.join(pc.state, 'on-restart'),
            `sh "${dataOf(pc)}/.swap/install-release.sh" --recover 9>&- > "${tried}" 2>&1; echo "$?" >> "${tried}"`,
        );
        const run = await pc.run({}, [], update);
        expect(run.code, run.err).toBe(0);
        expect(read(tried).toString()).toMatch(/another install of Mabel is running[^]*\n13\n$/);
        expect(installed(pc)).toBe('1.3.0');
    });

    it('LINUXINSTALL-56: what opens at the end of an install does not hold up the next one', async () => {
        server.publish(
            build('1.2.3', {
                steamEntry:
                    '#!/bin/sh\n(: >&9) 2> /dev/null && echo "the lock is held here"\necho "asked about Steam"\n',
            }),
        );
        const run = await newPc(server).run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain('asked about Steam');
        expect(run.out).not.toContain('the lock is held here');
    });

    it('LINUXINSTALL-56: nothing a run starts is handed the lock', async () => {
        const { pc, update } = await readyToUpdate();
        const held = path.join(tmp, 'held-by');
        const look = (who: string) =>
            `if (: >&9) 2> /dev/null; then echo "${who}" >> "${held}"; else echo "asked ${who}" >> "${held}"; fi`;
        write(path.join(pc.state, 'on-stop'), look('stop'));
        write(path.join(pc.state, 'on-restart'), look('restart'));
        const run = await pc.run({}, [], update);
        expect(run.code, run.err).toBe(0);
        expect(read(held).toString()).toBe('asked stop\nasked restart\n');
    });

    it('LINUXINSTALL-56: with no flock it says which package has it, and changes nothing', async () => {
        const { pc, update } = await readyToUpdate();
        const old = liveFiles(pc);
        fs.rmSync(path.join(tmp, 'pc-bin'), { recursive: true });
        const run = await pc.run({}, ['flock'], update);
        expect(run.code).toBe(10);
        expect(run.err).toContain('util-linux');
        expect(liveFiles(pc)).toEqual(old);
    });
});

describe('the updater’s call', () => {
    it('LINUXINSTALL-57: --update ends once the new Mabel answers: nothing for Steam, no page, no address', async () => {
        const { pc, next } = await readyToUpdate();
        const node = unpackedNode(next);
        const run = await pc.run({}, [], updateLine(next, node));
        expect(run.code, run.err).toBe(0);
        expect(installed(pc)).toBe('1.3.0');
        expect(run.out).toContain('Mabel 1.3.0 is installed and running.');
        expect(run.out).not.toContain('FAKE install-open ran');
        expect(run.out).not.toMatch(/Steam|http:/);
        /* and the same install by hand does both, so the check above could have seen them */
        const byHand = await pc.run({}, [], updateLine(next, node).replace(' --update', ''));
        expect(byHand.out).toContain('FAKE install-open ran');
        expect(byHand.out).toContain('http:');
    });

    it('LINUXINSTALL-57: a release that does not answer is put back with code 16, even when Mabel was not up just then', async () => {
        const { pc } = await readyToUpdate();
        const old = liveFiles(pc);
        fs.rmSync(path.join(pc.state, 'active'));
        const broken = build('1.4.0', { daemon: 'process.exit(1)\n' });
        const run = await pc.run(
            { MABEL_WAIT_SECONDS: '1' },
            [],
            updateLine(broken, unpackedNode(broken)),
        );
        expect(run.code, run.err).toBe(16);
        expect(run.err).toContain('Mabel is running again');
        expect(liveFiles(pc)).toEqual(old);
    });

    it('LINUXINSTALL-57: a copy the disk refuses ends with code 10, nothing stopped; an older release too', async () => {
        const { pc, update } = await readyToUpdate();
        const before = pc.calls().length;
        expect((await pc.run({ FAKE_FAIL_CP: 'web' }, [], update)).code).toBe(10);
        const older = build('1.0.0');
        expect((await pc.run({}, [], updateLine(older, unpackedNode(older)))).code).toBe(10);
        expect(pc.calls().slice(before)).not.toContain('--user stop mabel.service');
        expect(installed(pc)).toBe('1.2.3');
    });
});
