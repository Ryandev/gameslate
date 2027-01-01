import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { classify, verifyRelease } from '../deploy/linux/verify-release.mjs';
import { LINUX_UNINSTALL_COMMANDS } from '../packages/web/src/panels/UninstallLinux.js';
import {
    REPO,
    LINUX,
    STUB,
    VERSION,
    LAUNCHERS,
    NOW,
    sha256,
    read,
    write,
    type Built,
    build,
    type Run,
    type Pc,
    newPc,
    desktopUnit,
    server,
} from './linux-install-rig.js';

/* The one-step Linux install (docs/specs/linux-install.md): the console launchers and the network switch. */

/* LINUXINSTALL-42 to 45: the console launchers in the download's bin/ (#1120) */
describe('the console launchers', () => {
    const dataOf = (pc: Pc): string => path.join(pc.home, '.local/share/mabel');
    const binOf = (pc: Pc, ...rest: string[]): string => path.join(pc.home, '.local/bin', ...rest);
    const names = LAUNCHERS.map(([, name]) => name);
    const first = names[0] ?? 'no-launcher';
    const second = names[1] ?? 'no-launcher';
    const recordLines = (pc: Pc): string[] =>
        fs
            .readFileSync(path.join(dataOf(pc), 'launchers.sha256'), 'utf8')
            .split('\n')
            .filter(Boolean)
            .sort();
    const lineOf = (name: string, text: Buffer | string): string => `${sha256(text)}  ${name}`;
    /* the installer inside an unpacked release, run by hand against an install that already has Node */
    const runIn = (pc: Pc, built: Built, extra: Record<string, string> = {}): Promise<Run> => {
        const sha = read(dataOf(pc), 'node/.mabel-node-sha256').toString().trim();
        const installer = path.join(built.dirs.stage, releaseFolder(built), 'install-release.sh');
        return pc.run(
            extra,
            [],
            `sh "${installer}" --node "${path.join(dataOf(pc), 'node')}" --node-sha256 ${sha} < /dev/null\n`,
        );
    };
    const releaseFolder = (built: Built): string => {
        const { version } = built;
        return `mabel-${version}`;
    };
    const stageBin = (built: Built, ...rest: string[]): string =>
        path.join(built.dirs.stage, releaseFolder(built), 'bin', ...rest);
    /* every launcher with a program no computer has: the real ones name ChimeraOS's, which the gaming PC holds */
    const noPrograms = (): Record<string, string> =>
        Object.fromEntries(
            names.map(name => [
                name,
                `#!/bin/sh\nexec mabel run -- /no-such-folder/${name} "$@"\n`,
            ]),
        );
    const changed = (): Record<string, string> => ({
        [first]: '#!/bin/sh\n# the next first\n',
        [second]: '#!/bin/sh\n# the next second\n',
    });

    it('LINUXINSTALL-42, 43, 44: puts every launcher the release packs beside the command, at mode 755, and records them', async () => {
        expect(names.length).toBeGreaterThan(5);
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        for (const [from, name] of LAUNCHERS) {
            expect(read(binOf(pc, name)).equals(read(REPO, from)), name).toBe(true);
            expect(fs.statSync(binOf(pc, name)).mode & 0o777, name).toBe(0o755);
        }
        expect(fs.readdirSync(binOf(pc)).sort()).toEqual(['mabel', ...names].sort());
        expect(recordLines(pc)).toEqual(
            LAUNCHERS.map(([from, name]) => lineOf(name, read(REPO, from))).sort(),
        );
    });

    it('LINUXINSTALL-43: a rerun writes nothing and says so', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const files = [...names.map(n => binOf(pc, n)), path.join(dataOf(pc), 'launchers.sha256')];
        const before = files.map(f => fs.statSync(f).mtimeMs);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain('Nothing to change');
        expect(run.out).toContain('the console launchers are in');
        expect(run.out).toContain('(already as it should be)');
        expect(files.map(f => fs.statSync(f).mtimeMs)).toEqual(before);
        expect(fs.readdirSync(binOf(pc)).sort()).toEqual(['mabel', ...names].sort());
    });

    it('LINUXINSTALL-44: an update replaces a launcher nobody changed, and keeps one the player changed with the new one beside it', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const original = read(binOf(pc, first));
        fs.writeFileSync(binOf(pc, first), '#!/bin/sh\n# mine\n', { mode: 0o755 });
        const next = changed();
        server.publish(build('1.3.0', { launchers: next }));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(read(binOf(pc, first)).toString()).toBe('#!/bin/sh\n# mine\n');
        expect(read(binOf(pc, `${first}.new`)).toString()).toBe(next[first]);
        expect(fs.statSync(binOf(pc, `${first}.new`)).mode & 0o777).toBe(0o755);
        expect(read(binOf(pc, second)).toString()).toBe(next[second]);
        expect(fs.existsSync(binOf(pc, `${second}.new`))).toBe(false);
        expect(run.out).toContain(`${first}.new`);
        expect(run.out).toContain("isn't the one this installer put there");
        /* the record keeps what the install put in the changed one's place, and has the replaced one's new copy */
        expect(recordLines(pc)).toContain(lineOf(first, original));
        expect(recordLines(pc)).toContain(lineOf(second, next[second] ?? ''));
        /* a rerun leaves both as they are, and still says the player's file was kept */
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(read(binOf(pc, first)).toString()).toBe('#!/bin/sh\n# mine\n');
        expect(read(binOf(pc, `${first}.new`)).toString()).toBe(next[first]);
        expect(again.out).toContain(`${first}.new`);
    });

    it('LINUXINSTALL-44: a launcher already there that no install recorded is kept, not overwritten', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(binOf(pc, first), '#!/bin/sh\n# copied by hand\n', 0o755);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(read(binOf(pc, first)).toString()).toBe('#!/bin/sh\n# copied by hand\n');
        expect(fs.existsSync(binOf(pc, `${first}.new`))).toBe(true);
        expect(recordLines(pc).some(line => line.endsWith(`  ${first}`))).toBe(false);
        /* the release's copy beside it is recorded too (LINUXINSTALL-49), so the one line the hand copy lacks is made up */
        expect(recordLines(pc)).toHaveLength(names.length);
    });

    it('LINUXINSTALL-46: a launcher copied by hand that equals the release is taken over: recorded, nothing written, nothing beside it', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const [firstFrom] = LAUNCHERS[0] ?? [];
        const text = read(REPO, firstFrom ?? 'missing');
        write(binOf(pc, first), text, 0o755);
        const before = fs.statSync(binOf(pc, first)).mtimeMs;
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(fs.statSync(binOf(pc, first)).mtimeMs).toBe(before);
        expect(fs.existsSync(binOf(pc, `${first}.new`))).toBe(false);
        expect(recordLines(pc)).toContain(lineOf(first, text));
        expect(recordLines(pc)).toHaveLength(names.length);
        expect(run.out).not.toContain('kept your');
        /* a rerun changes nothing */
        const again = await pc.run();
        expect(again.out).toContain('Nothing to change');
    });

    it('LINUXINSTALL-47: a launcher name that is a link or not a plain file is left alone and named, with nothing beside it', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const target = path.join(pc.home, 'elsewhere');
        const [firstFrom] = LAUNCHERS[0] ?? [];
        /* one link to a file equal to the release's, one to a different file, one a folder */
        write(target, read(REPO, firstFrom ?? 'missing'), 0o755);
        fs.mkdirSync(binOf(pc), { recursive: true });
        fs.symlinkSync(target, binOf(pc, first));
        const other = path.join(pc.home, 'other-target');
        write(other, 'mine\n', 0o755);
        fs.symlinkSync(other, binOf(pc, second));
        const third = names[2] ?? 'no-launcher';
        fs.mkdirSync(binOf(pc, third));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        for (const name of [first, second]) {
            expect(fs.lstatSync(binOf(pc, name)).isSymbolicLink(), name).toBe(true);
            expect(fs.existsSync(binOf(pc, `${name}.new`)), name).toBe(false);
        }
        expect(read(target).equals(read(REPO, firstFrom ?? 'missing'))).toBe(true);
        expect(read(other).toString()).toBe('mine\n');
        expect(fs.statSync(binOf(pc, third)).isDirectory()).toBe(true);
        expect(fs.existsSync(binOf(pc, `${third}.new`))).toBe(false);
        expect(run.out).toContain(`left ${first} in`);
        expect(run.out).toContain('it is a link');
        expect(run.out).toContain(`left ${second} in`);
        expect(run.out).toContain(`left ${third} in`);
        expect(run.out).toContain('it is not a plain file');
        const recorded = recordLines(pc).map(l => l.split('  ')[1]);
        for (const name of [first, second, third]) expect(recorded).not.toContain(name);
    });

    it('LINUXINSTALL-43: an update that does not start puts the launchers and their record back', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const oldRecord = recordLines(pc);
        const oldFirst = read(binOf(pc, first));
        write(path.join(pc.state, 'restart-fails-once'), '');
        server.publish(build('1.3.0', { launchers: changed() }));
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain('The old install is put back');
        expect(read(binOf(pc, first)).equals(oldFirst)).toBe(true);
        expect(recordLines(pc)).toEqual(oldRecord);
        expect(fs.readdirSync(binOf(pc)).sort()).toEqual(['mabel', ...names].sort());
    });

    it('LINUXINSTALL-42, 43: a launcher added to the download is installed with no change to the script, and taken away again when the update is put back', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const installer = read(LINUX, 'install-release.sh').toString();
        for (const name of names) expect(installer, name).not.toContain(name);
        const added = 'zz-launcher';
        const failing = build('1.3.0');
        write(stageBin(failing, added), '#!/bin/sh\n# added\n', 0o644);
        write(path.join(pc.state, 'restart-fails-once'), '');
        const failed = await runIn(pc, failing);
        expect(failed.code).toBe(1);
        expect(fs.existsSync(binOf(pc, added))).toBe(false);
        const fine = build('1.3.0');
        write(stageBin(fine, added), '#!/bin/sh\n# added\n', 0o644);
        const run = await runIn(pc, fine);
        expect(run.code, run.err).toBe(0);
        expect(read(binOf(pc, added)).toString()).toBe('#!/bin/sh\n# added\n');
        expect(fs.statSync(binOf(pc, added)).mode & 0o777).toBe(0o755);
        expect(recordLines(pc)).toContain(lineOf(added, '#!/bin/sh\n# added\n'));
    });

    it('LINUXINSTALL-45: the end says how to start a console game, before the Steam question and the page', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        const line = run.out.split('\n').find(l => l.includes('console game'));
        expect(line).toBeDefined();
        expect(line).toContain('docs/install-linux-manual.md');
        expect(run.out.indexOf('console game')).toBeLessThan(run.out.indexOf('FAKE install-open'));
        expect(run.out.trimEnd().endsWith('FAKE install-open ran')).toBe(true);
    });

    it('LINUXINSTALL-45: a release with no launcher says nothing of consoles and writes no record', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        fs.rmSync(path.join(dataOf(pc), 'launchers.sha256'));
        const bare = build('1.2.3');
        for (const name of names) fs.rmSync(stageBin(bare, name));
        const run = await runIn(pc, bare);
        expect(run.code, run.err).toBe(0);
        expect(run.out).not.toContain('console game');
        expect(fs.existsSync(path.join(dataOf(pc), 'launchers.sha256'))).toBe(false);
    });

    it("LINUXINSTALL-42: the check knows every launcher the release packs, and refuses one that isn't the tag's", () => {
        for (const name of names) {
            expect(classify(`bin/${name}`), name).toBe('tag');
            expect(STUB, name).toContain(`deploy/${name}`);
        }
        expect(classify('bin/not-a-launcher.sh')).toBeNull();
        const check = (built: Built) =>
            verifyRelease({
                ...built.dirs,
                rootText: built.rootText,
                tag: `v${VERSION}`,
                nowMs: NOW,
            });
        expect(() => check(build(VERSION, { launchers: { [first]: 'a' } }))).not.toThrow();
        const tampered = build(VERSION);
        write(stageBin(tampered, first), '#!/bin/sh\nevil\n');
        expect(() => check(tampered)).toThrow(`bin/${first} isn't the copy in the release's tag`);
    });

    it('LINUXINSTALL-42, 58: a launcher newer than the install line, which fetched no copy of it, is taken; one that differs from its copy is refused', () => {
        const extra = build(VERSION, {
            tree: folder => write(path.join(folder, 'bin/zz-mabel'), '#!/bin/sh\n', 0o755),
        });
        const check = () =>
            verifyRelease({
                ...extra.dirs,
                rootText: extra.rootText,
                tag: `v${VERSION}`,
                nowMs: NOW,
            });
        expect(check).not.toThrow();
        write(path.join(extra.dirs.rawDir, 'zz-mabel'), '#!/bin/sh\n# another\n');
        expect(check).toThrow("bin/zz-mabel isn't the copy in the release's tag");
    });

    it("LINUXINSTALL-48: a rerun leaves the player's own .back files and folders, and removes the installer's own leftovers of a killed run", async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const dead = 2147480000;
        const mine = [
            `.launcher-${first}.new-${dead}`,
            `.${first}.back-${dead}`,
            `.mabel.back-${dead}`,
        ];
        for (const name of mine) write(binOf(pc, name), 'the installer\n');
        const theirs = [
            `${first}.back-${dead}`,
            `${first}.back-20261229`,
            `${first}.new.back-${dead}`,
            `mabel.back-${dead}`,
        ];
        for (const name of theirs) write(binOf(pc, name), 'my backup\n');
        write(binOf(pc, `my-${first}.back-${dead}`, 'inside'), 'my folder\n');
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        for (const name of mine) expect(fs.existsSync(binOf(pc, name)), name).toBe(false);
        for (const name of theirs)
            expect(read(binOf(pc, name)).toString(), name).toBe('my backup\n');
        expect(read(binOf(pc, `my-${first}.back-${dead}`, 'inside')).toString()).toBe(
            'my folder\n',
        );
    });

    it("LINUXINSTALL-48: a run that fails part way removes the copies it had made ready beside the player's files", async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const last = [...names].sort().at(-1) ?? 'no-launcher';
        const run = await pc.run({ FAKE_FAIL_CP: `.launcher-${last}.new` });
        expect(run.code).toBe(1);
        expect(fs.readdirSync(binOf(pc)).filter(n => n.startsWith('.'))).toEqual([]);
    });

    it('LINUXINSTALL-49: a .new the install wrote is replaced by the next release; one the player edited is left, named and untouched', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        write(binOf(pc, first), '#!/bin/sh\n# mine\n', 0o755);
        const next = (n: number): Record<string, string> => ({
            [first]: `#!/bin/sh\n# release ${n}\n`,
        });
        server.publish(build('1.3.0', { launchers: next(3) }));
        expect((await pc.run()).code).toBe(0);
        expect(read(binOf(pc, `${first}.new`)).toString()).toBe(next(3)[first]);
        expect(recordLines(pc)).toContain(lineOf(`${first}.new`, next(3)[first] ?? ''));
        server.publish(build('1.4.0', { launchers: next(4) }));
        expect((await pc.run()).code).toBe(0);
        expect(read(binOf(pc, `${first}.new`)).toString()).toBe(next(4)[first]);
        expect(recordLines(pc)).toContain(lineOf(`${first}.new`, next(4)[first] ?? ''));
        write(binOf(pc, `${first}.new`), 'my merge, half done\n', 0o644);
        server.publish(build('1.5.0', { launchers: next(5) }));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(read(binOf(pc, `${first}.new`)).toString()).toBe('my merge, half done\n');
        expect(read(binOf(pc, first)).toString()).toBe('#!/bin/sh\n# mine\n');
        expect(run.out).toContain(`left ${first}.new in`);
    });

    it('LINUXINSTALL-49: a .new that is a link, a folder or a file no install wrote is left as it is and named, and the install goes on', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(binOf(pc, first), '#!/bin/sh\n# mine\n', 0o755);
        write(binOf(pc, second), '#!/bin/sh\n# mine too\n', 0o755);
        const folder = path.join(pc.home, 'a-folder');
        fs.mkdirSync(folder);
        fs.symlinkSync(folder, binOf(pc, `${first}.new`));
        write(binOf(pc, `${second}.new`), 'my merge\n', 0o644);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(run.err).not.toContain('disk full');
        expect(fs.lstatSync(binOf(pc, `${first}.new`)).isSymbolicLink()).toBe(true);
        expect(fs.readdirSync(folder)).toEqual([]);
        expect(read(binOf(pc, `${second}.new`)).toString()).toBe('my merge\n');
        expect(run.out).toContain(`left ${first}.new in`);
        expect(run.out).toContain(`left ${second}.new in`);
        const recorded = recordLines(pc).map(l => l.split('  ')[1]);
        expect(recorded).not.toContain(`${first}.new`);
        expect(recorded).not.toContain(`${second}.new`);
    });

    const programLauncher = '#!/bin/sh\nexec "$HOME/.local/bin/mabel" run -- /bin/sh "$@"\n';
    const closing = (run: Run): string =>
        run.out.split('\n').find(l => l.includes('console game')) ?? 'no such line';

    it("LINUXINSTALL-50: the closing line names a launcher that is in place and whose program is there, with its full path and the manual's address", async () => {
        server.publish(
            build(VERSION, { launchers: { ...noPrograms(), [first]: programLauncher } }),
        );
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        const line = closing(run);
        expect(line).toContain(`such as ${binOf(pc, first)} <game>`);
        expect(line).toContain(
            `https://github.com/mabelguide/mabelguide/blob/v${VERSION}/docs/install-linux-manual.md`,
        );
        expect(line).not.toMatch(/(^|\s)docs\//);
    });

    it('LINUXINSTALL-50: with no launcher whose program is there, it names none as ready and says what each needs', async () => {
        server.publish(build(VERSION, { launchers: noPrograms() }));
        const plain = newPc(server);
        const run = await plain.run();
        expect(run.code, run.err).toBe(0);
        expect(closing(run)).not.toContain('such as');
        expect(closing(run)).toContain('needs');
        expect(closing(run)).toContain(
            `https://github.com/mabelguide/mabelguide/blob/v${VERSION}/docs/install-linux-manual.md`,
        );
    });

    it('LINUXINSTALL-50: a launcher this run left alone is never the example', async () => {
        server.publish(
            build(VERSION, { launchers: { ...noPrograms(), [first]: programLauncher } }),
        );
        const pc = newPc(server);
        write(binOf(pc, first), '#!/bin/sh\n# mine\n', 0o755);
        const left = await pc.run();
        expect(left.code, left.err).toBe(0);
        expect(closing(left)).not.toContain('such as');
    });

    it('LINUXINSTALL-51: when every launcher is a link the old record loses its lines', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        expect(recordLines(pc)).toHaveLength(names.length);
        for (const name of names) {
            const target = path.join(pc.home, `target-${name}`);
            write(target, read(binOf(pc, name)), 0o755);
            fs.rmSync(binOf(pc, name));
            fs.symlinkSync(target, binOf(pc, name));
        }
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(recordLines(pc)).toEqual([]);
    });

    /* vitest can't stop a synchronous child: without a limit of its own, one that never ends holds the whole run */
    const SHELL_LIMIT_MS = 60_000;
    /* the uninstall line (UNINSTALL-13, 14), run for real beside a record the installer wrote. A Mac has no sha256sum:
     * shasum stands in, last on the PATH. Ahead of the real one it loops for ever where shasum is itself a
     * stand-in that calls sha256sum (the check runner's, deploy/gs-runner-shasum). */
    const uninstallLine = LINUX_UNINSTALL_COMMANDS.split('\n').find(l =>
        l.includes('launchers.sha256'),
    );
    const runUninstall = (pc: Pc): { out: string; err: string } => {
        const shim = path.join(pc.state, 'uninstall-shim');
        write(path.join(shim, 'sha256sum'), '#!/bin/sh\nexec shasum -a 256 "$@"\n', 0o755);
        const done = spawnSync('sh', ['-c', uninstallLine ?? 'false'], {
            env: { PATH: `${process.env.PATH ?? ''}:${shim}`, HOME: pc.home },
            encoding: 'utf8',
            timeout: SHELL_LIMIT_MS,
        });
        return { out: done.stdout, err: done.stderr };
    };

    it("UNINSTALL-14: after the record's own lines, the line names every launcher and .new still there, with a record the installer wrote", async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        write(binOf(pc, first), '#!/bin/sh\n# mine\n', 0o755);
        server.publish(build('1.3.0', { launchers: changed() }));
        expect((await pc.run()).code).toBe(0);
        write(binOf(pc, `${first}.new`), 'my merge\n', 0o644);
        const target = path.join(pc.home, 'elsewhere');
        write(target, read(binOf(pc, second)), 0o755);
        fs.rmSync(binOf(pc, second));
        fs.symlinkSync(target, binOf(pc, second));
        expect((await pc.run()).code).toBe(0);
        const { out, err } = runUninstall(pc);
        expect(err).toBe('');
        for (const stays of [first, `${first}.new`, second])
            expect(out, stays).toContain(`left ~/.local/bin/${stays}`);
        expect(fs.readdirSync(binOf(pc)).sort()).toEqual(
            ['mabel', first, `${first}.new`, second].sort(),
        );
    });

    it('UNINSTALL-14: with no record at all (a hand install) it names what is there and prints no error', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        fs.rmSync(path.join(dataOf(pc), 'launchers.sha256'));
        const { out, err } = runUninstall(pc);
        expect(err).toBe('');
        for (const name of names) expect(out, name).toContain(`left ~/.local/bin/${name}`);
        expect(fs.readdirSync(binOf(pc)).sort()).toEqual(['mabel', ...names].sort());
    });

    it('UNINSTALL-13: with rm asking first (an alias) every launcher the record matches is still removed', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        /* a plain `rm <file>` here reads the record's next line, as `rm -i` reads the terminal, and removes nothing */
        const asking = path.join(pc.state, 'asking-rm');
        write(
            path.join(asking, 'rm'),
            '#!/bin/sh\nif [ "$1" = -f ]; then exec /bin/rm "$@"; fi\nread -r _ || true\nexit 0\n',
            0o755,
        );
        const shim = path.join(pc.state, 'uninstall-shim');
        write(path.join(shim, 'sha256sum'), '#!/bin/sh\nexec shasum -a 256 "$@"\n', 0o755);
        const done = spawnSync('sh', ['-c', uninstallLine ?? 'false'], {
            env: { PATH: `${asking}:${process.env.PATH ?? ''}:${shim}`, HOME: pc.home },
            encoding: 'utf8',
            timeout: SHELL_LIMIT_MS,
        });
        expect(done.stderr).toBe('');
        expect(fs.readdirSync(binOf(pc))).toEqual(['mabel']);
    });

    it("LINUXINSTALL-53: the README and the manual give the install line, naming a release's tag, and send nobody to a site that denies it", () => {
        const line =
            /curl -fsSL https:\/\/raw\.githubusercontent\.com\/mabelguide\/mabelguide\/v\d+\.\d+\.\d+\/deploy\/linux\/install\.sh \| sh/;
        for (const file of ['README.md', 'docs/install-linux-manual.md']) {
            const text = read(REPO, file).toString();
            expect(text, file).toMatch(line);
            expect(text, file).not.toMatch(
                /site[^.]{0,60}one-line install|one-line install[^.]{0,80}site/,
            );
        }
        expect(read(REPO, 'README.md').toString()).toContain('one line installs it');
    });

    it('LINUXINSTALL-52: a launcher equal to the release but not executable is made executable and recorded', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const [firstFrom] = LAUNCHERS[0] ?? [];
        const text = read(REPO, firstFrom ?? 'missing');
        write(binOf(pc, first), text, 0o644);
        fs.chmodSync(binOf(pc, first), 0o644);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(fs.statSync(binOf(pc, first)).mode & 0o777).toBe(0o755);
        expect(fs.existsSync(binOf(pc, `${first}.new`))).toBe(false);
        expect(recordLines(pc)).toContain(lineOf(first, text));
    });

    it('LINUXINSTALL-52: a folder where the record belongs stops the install before anything is written', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        fs.mkdirSync(path.join(dataOf(pc), 'launchers.sha256'), { recursive: true });
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain('launchers.sha256 is a folder');
        expect(run.err).toContain('Nothing was changed');
        expect(fs.existsSync(binOf(pc, 'mabel'))).toBe(false);
    });

    it('LINUXINSTALL-52: a first install that does not answer does not say an old install is kept', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(path.join(pc.state, 'restart-fails'), '');
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err.toLowerCase()).not.toContain('old install is kept');
    });

    it("LINUXINSTALL-52: a launcher kept as the player's is said not to be the one the installer put there, not to be one they changed", async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(binOf(pc, first), '#!/bin/sh\n# from an older release\n', 0o755);
        const kept = await pc.run();
        expect(kept.code, kept.err).toBe(0);
        expect(kept.out).toContain(`kept your ${first}`);
        expect(kept.out).toContain("isn't the one this installer put there");
        expect(kept.out).not.toContain('you changed');
    });
});

describe('the network switch', () => {
    it("LINUXINSTALL-26: the gaming PC's unit keeps its setting between markers, and the desktop's unit has no setting", async () => {
        const gaming = read(REPO, 'deploy/mabel.service').toString();
        expect(gaming).toContain('Environment=MABEL_NETWORK_ACCESS=always');
        expect(desktopUnit(gaming)).not.toContain('MABEL_NETWORK_ACCESS');
        expect(desktopUnit(gaming)).not.toContain('gaming-pc-only');
        expect(desktopUnit(gaming)).toContain('Environment=MABEL_PORT=4310');
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const unit = read(pc.home, '.config/systemd/user/mabel.service').toString();
        expect(unit).not.toContain('MABEL_NETWORK_ACCESS');
        expect(unit).not.toContain('always');
    });

    it('LINUXINSTALL-37: the by-hand install steps never send a desktop to the unit as it is, with the switch on', () => {
        /* the by-hand steps moved from the README to docs/install-linux-manual.md (#313) */
        const readme = fs.readFileSync(path.join(REPO, 'docs/install-linux-manual.md'), 'utf8');
        const step = readme.slice(readme.indexOf('To start it at login'));
        const copy = step.slice(0, step.indexOf('5. Launch games'));
        expect(copy).toContain('# gaming-pc-only: begin');
        expect(copy).toContain('# gaming-pc-only: end');
        expect(copy).toContain('delete');
        expect(readme).not.toMatch(/as the `mabel.service` below does/);
    });

    it('STEAMENTRY-07: the entry is offered at the end where Steam is, added only on a yes, and a refusal never fails the install', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const config = path.join(pc.home, '.local/share/Steam/userdata/7/config');
        fs.mkdirSync(config, { recursive: true });
        const list = path.join(config, 'shortcuts.vdf');
        const steam = {
            GS_STEAM_MINIBROWSER: '/bin/sh',
            GS_STEAM_EPIPHANY: '',
            GS_STEAM_OS_RELEASE: '/dev/null',
            GS_STEAM_PROC: path.join(pc.state, 'proc'),
            GS_STEAM_TTY: path.join(pc.state, 'tty'),
        };
        fs.mkdirSync(steam.GS_STEAM_PROC);
        const command = path.join(pc.home, '.local/share/mabel/gs-steam-entry');
        /* no terminal: how to add it later, and nothing written */
        const unasked = await pc.run(steam);
        expect(unasked.code, unasked.err).toBe(0);
        expect(unasked.out).toContain(`${command} shortcut add`);
        expect(fs.existsSync(list)).toBe(false);
        /* a list it can't read: said, left alone, and the install is still a good one */
        fs.writeFileSync(steam.GS_STEAM_TTY, 'y\n');
        fs.writeFileSync(list, 'not a list');
        const unreadable = await pc.run(steam);
        expect(unreadable.code, unreadable.err).toBe(0);
        expect(unreadable.out).toContain("Steam's list of games can't be read");
        expect(fs.readFileSync(list, 'utf8')).toBe('not a list');
        fs.rmSync(list);
        const asked = await pc.run(steam);
        expect(asked.code, asked.err).toBe(0);
        expect(asked.out).toContain('Added Mabel to Steam');
        expect(fs.readFileSync(list).includes(`"${command}"`)).toBe(true);
        expect(asked.out.trimEnd().endsWith('FAKE install-open ran')).toBe(true);
    });

    it('STEAMENTRY-07: Ctrl-C at the question ends the question, and the install goes on to its last step', async () => {
        /* a terminal's Ctrl-C reaches the installer and what it runs alike */
        server.publish(
            build(VERSION, { steamEntry: '#!/bin/sh\nkill -INT "$PPID"\nkill -INT $$\nsleep 5\n' }),
        );
        const run = await newPc(server).run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain("Mabel wasn't offered to Steam. It works without it.");
        expect(run.out.trimEnd().endsWith('FAKE install-open ran')).toBe(true);
    });

    it('LINUXINSTALL-26: with the switch off, the end of the install names it where the QR would be', async () => {
        server.publish(
            build(VERSION, {
                daemon: [
                    'if (process.argv[2] === "status") {',
                    '  console.log("  Open on this computer: http://localhost:4310/");',
                    '  console.log("  Other devices on the network can\'t connect: to let them, open Settings → Share with another device on this computer.");',
                    '}',
                    'if (process.argv[2] === "install-open") console.log("FAKE install-open ran");',
                ].join('\n'),
            }),
        );
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain('Let other devices on this network connect');
        expect(run.out).toContain('Settings');
        expect(run.out).not.toContain('\u2580');
        expect(run.out.trimEnd().endsWith('FAKE install-open ran')).toBe(true);
    });
});
