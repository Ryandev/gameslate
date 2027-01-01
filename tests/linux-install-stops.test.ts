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
    write,
    type Built,
    type Pc,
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
 * command, the unit, a launcher, their record and the plugin choice with the daemon's record of it */
async function readyToUpdate(): Promise<{ pc: Pc; next: Built; update: string }> {
    server.publish(build('1.2.3', { launchers: { 'n64-mabel': '#!/bin/sh\n# 1.2.3\n' } }));
    const pc = newPc(server);
    const first = await pc.run();
    expect(first.code, first.err).toBe(0);
    for (const rel of ['.local/bin/mabel', '.config/systemd/user/mabel.service'])
        fs.appendFileSync(path.join(pc.home, rel), '# an edit\n');
    write(recordOf(pc), '{"old":"record"}');
    const next = build('1.3.0', {
        newNode: true,
        launchers: { 'n64-mabel': '#!/bin/sh\n# 1.3.0\n' },
    });
    const update = updateLine(next, unpackedNode(next), '--plugins beta-game');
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
            'no mark, 1.2.3 in place, Mabel stopped',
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
        expect(login.code, login.err).toBe(0);
        expect(login.out).not.toContain('Mabel is running again');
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
        const run = await pc.run({ FAKE_FAIL_MV: '.old-*web /*mabel/web' });
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain("couldn't be put back whole");
        expect(installed(pc)).toBe('1.3.0');
        expect(fs.existsSync(path.join(dataOf(pc), 'HOW-TO-REPAIR-MABEL.txt'))).toBe(false);
    });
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

    it('LINUXINSTALL-55: the record put back is a plain file, whatever is in its place, and nothing is written elsewhere', async () => {
        const { pc, next } = await readyToUpdate();
        const elsewhere = path.join(tmp, 'elsewhere');
        write(elsewhere, 'somebody else’s');
        /* the new Mabel starts, leaves a link where its record is, and never answers */
        const broken = path.join(next.dirs.stage, 'mabel-1.3.0/mabel.mjs');
        write(
            broken,
            `import fs from 'node:fs';\nif (process.argv[2] === 'status') {\n  const at = ${JSON.stringify(recordOf(pc))};\n  fs.rmSync(at, { force: true });\n  fs.symlinkSync(${JSON.stringify(elsewhere)}, at);\n  process.exit(1);\n}\n`,
        );
        const run = await pc.run(
            { MABEL_WAIT_SECONDS: '1' },
            [],
            updateLine(next, unpackedNode(next), '--plugins beta-game'),
        );
        expect(run.code, run.err).toBe(11);
        expect(fs.lstatSync(recordOf(pc)).isFile()).toBe(true);
        expect(read(recordOf(pc)).toString()).toBe('{"old":"record"}');
        expect(read(elsewhere).toString()).toBe('somebody else’s');
    });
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

    it('LINUXINSTALL-57: a release that does not answer is put back with code 11, even when Mabel was not up just then', async () => {
        const { pc } = await readyToUpdate();
        const old = liveFiles(pc);
        fs.rmSync(path.join(pc.state, 'active'));
        const broken = build('1.4.0', { daemon: 'process.exit(1)\n' });
        const run = await pc.run(
            { MABEL_WAIT_SECONDS: '1' },
            [],
            updateLine(broken, unpackedNode(broken)),
        );
        expect(run.code, run.err).toBe(11);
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
