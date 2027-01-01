import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import {
    classify,
    checkLinuxManifest,
    verifySigned,
    SIGNED_KINDS,
    TAG_COPIES,
    verifyRelease,
} from '../deploy/linux/verify-release.mjs';
import { printAddressBundle } from '../tools/build-print-address.mjs';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import {
    publicKeyText,
    SIGNED_KINDS as TOOL_KINDS,
    signFile,
    statementText,
    verifyFile,
} from '../tools/update-signing.mjs';
import {
    REPO,
    LINUX,
    STUB,
    VERSION,
    INDEX_IDS,
    NOW,
    ADDRESS,
    write,
    rootKey,
    releaseKey,
    otherKey,
    tmp,
    type Tamper,
    type Built,
    build,
    pcTools,
    type Run,
    type Pc,
    newPc,
    listing,
    decodeQr,
    read,
    server,
} from './linux-install-rig.js';

/* The one-step Linux install (docs/specs/linux-install.md): the choice of plugins, the verifier and the files the install is made of. */

describe('the choice of plugins (PLUGINS-27)', () => {
    const wantedOf = (pc: Pc): string =>
        path.join(pc.home, '.local/share/mabel/plugins-wanted.json');
    const choiceOf = (pc: Pc): { installId: string; ids: string[] } =>
        z
            .object({ installId: z.string(), ids: z.array(z.string()) })
            .parse(JSON.parse(fs.readFileSync(wantedOf(pc), 'utf8')));
    const withRelease = (): void => {
        server.publish(build(VERSION));
    };
    const restarts = (pc: Pc): number =>
        pc.calls().filter(c => c.endsWith('restart mabel.service')).length;

    it('PLUGINS-27: a plain first install records every plugin the release holds, with an id the daemon reads', async () => {
        withRelease();
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        const choice = choiceOf(pc);
        expect(choice.ids).toEqual(INDEX_IDS);
        expect(choice.installId).toMatch(/^[A-Za-z0-9._-]{1,64}$/);
        expect(run.out).toContain('alpha-game, beta-game, gamma-game');
    });

    it('PLUGINS-27: --plugins names a list (spaced, or with =), none gives an empty one, a repeated id counts once', async () => {
        withRelease();
        const spaced = newPc(server);
        expect((await spaced.run({}, [], STUB, ['--plugins', 'beta-game,alpha-game'])).code).toBe(
            0,
        );
        expect(choiceOf(spaced).ids).toEqual(['beta-game', 'alpha-game']);
        fs.rmSync(spaced.home, { recursive: true, force: true });
        const equals = newPc(server);
        expect((await equals.run({}, [], STUB, ['--plugins=gamma-game,gamma-game'])).code).toBe(0);
        expect(choiceOf(equals).ids).toEqual(['gamma-game']);
        fs.rmSync(equals.home, { recursive: true, force: true });
        const none = newPc(server);
        const run = await none.run({}, [], STUB, ['--plugins', 'none']);
        expect(run.code, run.err).toBe(0);
        expect(choiceOf(none).ids).toEqual([]);
        expect(run.out).toContain('no plugins');
    });

    it('PLUGINS-27: MABEL_PLUGINS says the same, and the option beats it', async () => {
        withRelease();
        const env = newPc(server);
        expect((await env.run({ MABEL_PLUGINS: 'beta-game' })).code).toBe(0);
        expect(choiceOf(env).ids).toEqual(['beta-game']);
        fs.rmSync(env.home, { recursive: true, force: true });
        const both = newPc(server);
        expect(
            (await both.run({ MABEL_PLUGINS: 'beta-game' }, [], STUB, ['--plugins', 'none'])).code,
        ).toBe(0);
        expect(choiceOf(both).ids).toEqual([]);
    });

    it('PLUGINS-27: an id the release does not hold stops the install, naming the ids it holds, with nothing written', async () => {
        withRelease();
        const pc = newPc(server);
        const run = await pc.run({}, [], STUB, ['--plugins', 'alpha-game,missing-game']);
        expect(run.code).toBe(1);
        expect(run.err).toContain("this release doesn't hold a plugin called 'missing-game'");
        expect(run.err).toContain('The plugins it holds: alpha-game, beta-game, gamma-game.');
        expect(run.err).toContain('Nothing was installed.');
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(restarts(pc)).toBe(0);
        /* it is refused before the release's tarball is asked for */
        expect(server.requests.some(r => r.includes(`mabel-${VERSION}.tar.gz`))).toBe(false);
    });

    it('PLUGINS-27: a list that is not ids, or none beside ids, is refused before any request', async () => {
        withRelease();
        const pc = newPc(server);
        const cases: [string, string][] = [
            ['Alpha-Game', "'Alpha-Game' isn't a plugin id"],
            ['alpha-game, beta-game', "' beta-game' isn't a plugin id"],
            ['alpha-game,', "'' isn't a plugin id"],
            ['none,alpha-game', "'none' can't be listed beside plugin ids"],
            ['../x', "'../x' isn't a plugin id"],
        ];
        for (const [list, said] of cases) {
            const run = await pc.run({}, [], STUB, ['--plugins', list]);
            expect(run.code, list).toBe(1);
            expect(run.err, list).toContain(said);
            expect(run.err).toContain('Nothing was installed.');
        }
        const empty = await pc.run({}, [], STUB, ['--plugins=']);
        expect(empty.code).toBe(1);
        expect(empty.err).toContain('--plugins needs a list of plugin ids separated by commas');
        const missing = await pc.run({}, [], STUB, ['--plugins']);
        expect(missing.code).toBe(1);
        expect(missing.err).toContain('--plugins needs a list');
        const other = await pc.run({}, [], STUB, ['--bogus']);
        expect(other.code).toBe(1);
        expect(other.err).toContain("doesn't know the option '--bogus'");
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('PLUGINS-27: the line run again with no option never writes "all" over an earlier choice', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
        const before = fs.readFileSync(wantedOf(pc), 'utf8');
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(fs.readFileSync(wantedOf(pc), 'utf8')).toBe(before);
        expect(again.out).toContain('your plugin choice is kept');
        /* a choice of none is a choice too */
        fs.rmSync(pc.home, { recursive: true, force: true });
        const bare = newPc(server);
        expect((await bare.run({}, [], STUB, ['--plugins', 'none'])).code).toBe(0);
        expect((await bare.run()).code).toBe(0);
        expect(choiceOf(bare).ids).toEqual([]);
    });

    const startOff = (pc: Pc): string => path.join(pc.home, '.local/share/mabel/updates-start-off');

    it('LINUXINSTALL-73: an install asks nothing about updates and leaves them on; --no-updates is there before Mabel first starts', async () => {
        withRelease();
        const plain = newPc(server);
        expect((await plain.run()).code).toBe(0);
        expect(fs.existsSync(startOff(plain))).toBe(false);
        fs.rmSync(plain.home, { recursive: true, force: true });
        const pc = newPc(server);
        /* run by the fake systemctl as Mabel is started */
        write(path.join(pc.state, 'on-restart'), `cp "${startOff(pc)}" "${pc.state}/seen"`);
        const run = await pc.run({}, [], STUB, ['--no-updates', '--plugins', 'beta-game']);
        expect(run.code, run.err).toBe(0);
        expect(fs.readFileSync(path.join(pc.state, 'seen'), 'utf8')).toBe('');
        expect(run.out).toContain('set automatic updates to off, for Mabel and its plugins');
        /* the option changes nothing else */
        expect(choiceOf(pc).ids).toEqual(['beta-game']);
    });

    it('LINUXINSTALL-73: each run with --no-updates leaves a new file for Mabel to obey; one without it, and an update, leave it as it is', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const settings = path.join(pc.home, '.config/mabel/config.json');
        write(settings, '{"checkForPluginUpdates": true}');
        const before = restarts(pc);
        expect((await pc.run({}, [], STUB, ['--no-updates'])).code).toBe(0);
        expect(fs.existsSync(startOff(pc))).toBe(true);
        /* Mabel reads it as it starts */
        expect(restarts(pc)).toBe(before + 1);
        const OLD = new Date('2026-06-01T12:00:00Z');
        fs.utimesSync(startOff(pc), OLD, OLD);
        const madeAt = (): number => fs.lstatSync(startOff(pc)).mtimeMs;
        const plain = await pc.run();
        expect(plain.code, plain.err).toBe(0);
        expect(restarts(pc)).toBe(before + 1);
        expect(madeAt()).toBe(OLD.getTime());
        /* a newer release over it, as the updater installs one */
        server.publish(build('1.3.0'));
        const newer = await pc.run();
        expect(newer.code, newer.err).toBe(0);
        expect(restarts(pc)).toBe(before + 2);
        expect(madeAt()).toBe(OLD.getTime());

        const again = await pc.run({}, [], STUB, ['--no-updates']);
        expect(again.code, again.err).toBe(0);
        expect(madeAt()).not.toBe(OLD.getTime());
        expect(fs.readFileSync(startOff(pc), 'utf8')).toBe('');
        expect(restarts(pc)).toBe(before + 3);
        expect(fs.readFileSync(settings, 'utf8')).toBe('{"checkForPluginUpdates": true}');
    });

    it('PLUGINS-27: an option given again writes a new installId and restarts Mabel so the choice is read', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
        const first = choiceOf(pc);
        const before = restarts(pc);
        const again = await pc.run({}, [], STUB, ['--plugins', 'beta-game']);
        expect(again.code, again.err).toBe(0);
        const second = choiceOf(pc);
        expect(second.ids).toEqual(['beta-game']);
        expect(second.installId).not.toBe(first.installId);
        expect(restarts(pc)).toBe(before + 1);
    });

    it('PLUGINS-27: an install from before the choice existed gets no file from a plain run', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        fs.rmSync(wantedOf(pc));
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(fs.existsSync(wantedOf(pc))).toBe(false);
    });

    const dataDirOf = (pc: Pc): string => path.join(pc.home, '.local/share/mabel');
    const stateLeft = (pc: Pc): string[] =>
        fs
            .readdirSync(dataDirOf(pc))
            .filter(n => n.startsWith('.new-') || n.startsWith('.old-') || n === '.restart-needed');
    const rawChoice = (pc: Pc): string => fs.readFileSync(wantedOf(pc), 'utf8');
    const installedWith = async (list: string): Promise<Pc> => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--plugins', list])).code).toBe(0);
        return pc;
    };

    it.each([
        ['a copy that fails', { FAKE_FAIL_CP: 'quickjs.wasm' }, ''],
        ['a move that fails', { FAKE_FAIL_MV: '.new-*web' }, ''],
        ['a restart that fails', {}, 'restart-fails-once'],
    ])(
        'PLUGINS-86: %s on an update with a new choice leaves the old choice, and no restart mark',
        async (_name, env, flag) => {
            const pc = await installedWith('beta-game');
            const before = rawChoice(pc);
            server.publish(build('1.3.0'));
            if (flag) write(path.join(pc.state, flag), '');
            const run = await pc.run(env, [], STUB, ['--plugins', 'none']);
            expect(run.code).toBe(1);
            expect(rawChoice(pc)).toBe(before);
            expect(stateLeft(pc)).toEqual([]);
            expect(run.out).not.toContain('recorded');
            /* and what it left is the old install, whose choice the next run still keeps */
            const again = await pc.run({}, [], STUB, []);
            expect(again.code, again.err).toBe(0);
            expect(choiceOf(pc).ids).toEqual(['beta-game']);
        },
    );

    it('PLUGINS-86: a restart that fails after only a new choice (nothing else changed) puts the old choice back', async () => {
        const pc = await installedWith('beta-game');
        const before = rawChoice(pc);
        write(path.join(pc.state, 'restart-fails-once'), '');
        const run = await pc.run({}, [], STUB, ['--plugins', 'none']);
        expect(run.code).toBe(1);
        expect(run.err).toContain('The old install is put back');
        expect(rawChoice(pc)).toBe(before);
        expect(stateLeft(pc)).toEqual([]);
    });

    it.each([
        ['a copy that fails', { FAKE_FAIL_CP: 'quickjs.wasm' }],
        ['a move that fails', { FAKE_FAIL_MV: '.new-*web' }],
    ])('PLUGINS-86: on a first install, %s leaves no choice behind', async (_name, env) => {
        withRelease();
        const pc = newPc(server);
        const run = await pc.run(env);
        expect(run.code).toBe(1);
        expect(fs.existsSync(wantedOf(pc))).toBe(false);
        expect(stateLeft(pc)).toEqual([]);
    });

    it('PLUGINS-87: a folder, or a link to one, at plugins-wanted.json stops the install before anything is written', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
        const wanted = wantedOf(pc);
        for (const how of ['folder', 'link']) {
            fs.rmSync(wanted, { recursive: true, force: true });
            const target = path.join(pc.home, 'elsewhere');
            if (how === 'folder') fs.mkdirSync(wanted);
            else {
                fs.mkdirSync(target, { recursive: true });
                fs.symlinkSync(target, wanted);
            }
            const run = await pc.run({}, [], STUB, ['--plugins', 'none']);
            expect(run.code, how).toBe(1);
            expect(run.err, how).toContain(`${wanted} is a folder`);
            expect(run.err, how).toContain('Nothing was changed');
            expect(run.out, how).not.toContain('recorded');
            expect(fs.readdirSync(wanted), how).toEqual([]);
            expect(stateLeft(pc), how).toEqual([]);
        }
    });

    it.each([
        ['folder', 'a folder'],
        ['link', 'a link to a folder'],
    ])(
        'PLUGINS-87: a plain run (no choice) with %s at plugins-wanted.json stops too, and does not say the choice is kept',
        async (how, _said) => {
            withRelease();
            const pc = newPc(server);
            expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
            const wanted = wantedOf(pc);
            fs.rmSync(wanted);
            const target = path.join(pc.home, 'elsewhere');
            if (how === 'folder') fs.mkdirSync(wanted);
            else {
                fs.mkdirSync(target, { recursive: true });
                fs.symlinkSync(target, wanted);
            }
            const run = await pc.run();
            expect(run.code, run.out).toBe(1);
            expect(run.err).toContain(`${wanted} is a folder`);
            expect(run.err).toContain('Nothing was changed');
            expect(run.out).not.toContain('your plugin choice is kept');
            expect(stateLeft(pc)).toEqual([]);
        },
    );

    it('PLUGINS-87: "Nothing was changed" is true on a home with no install: the folder is refused before the data folder is touched', async () => {
        withRelease();
        const pc = newPc(server);
        fs.mkdirSync(path.join(dataDirOf(pc), 'plugins-wanted.json'), { recursive: true });
        const before = listing(pc.home);
        const run = await pc.run({}, [], STUB, ['--plugins', 'none']);
        expect(run.code).toBe(1);
        expect(run.err).toContain('Nothing was changed');
        expect(listing(pc.home)).toEqual(before);
        const plain = await pc.run();
        expect(plain.code).toBe(1);
        expect(listing(pc.home)).toEqual(before);
    });

    it('LINUXINSTALL-41: a link to a file at plugins-wanted.json is never replaced by a plain file: a choice is refused, a plain run leaves it', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
        const wanted = wantedOf(pc);
        const target = path.join(pc.home, 'dotfiles-choice.json');
        fs.renameSync(wanted, target);
        fs.symlinkSync(target, wanted);
        const kept = fs.readFileSync(target, 'utf8');
        const before = listing(pc.home);
        const run = await pc.run({}, [], STUB, ['--plugins', 'none']);
        expect(run.code).toBe(1);
        expect(run.err).toContain(`${wanted} is a link`);
        expect(run.err).toContain('Nothing was changed');
        expect(fs.lstatSync(wanted).isSymbolicLink()).toBe(true);
        expect(fs.readFileSync(target, 'utf8')).toBe(kept);
        expect(stateLeft(pc)).toEqual([]);
        expect(listing(pc.home)).toEqual(before);
        /* with no choice to write the link stays, and its choice is kept */
        const plain = await pc.run();
        expect(plain.code, plain.err).toBe(0);
        expect(fs.lstatSync(wanted).isSymbolicLink()).toBe(true);
        expect(plain.out).toContain('your plugin choice is kept');
    });

    it.each([
        ['one the old daemon had recorded', '{"chosen":"old"}'],
        ['none (the old daemon had not run)', undefined],
    ])(
        'LINUXINSTALL-40: a put-back after the new daemon recorded its choice puts back %s, with the old plugins-wanted.json',
        async (_name, old) => {
            const pc = await installedWith('beta-game');
            const record = path.join(dataDirOf(pc), 'installed/installed.json');
            if (old !== undefined) write(record, old);
            const before = rawChoice(pc);
            /* the new daemon reads its choice into installed.json, then never answers */
            server.publish(
                build('1.3.0', {
                    daemon: [
                        'import fs from "node:fs";',
                        'if (process.argv[2] === "status") {',
                        `  fs.writeFileSync(process.env.HOME + "/.local/share/mabel/installed/installed.json", '{"chosen":"new"}');`,
                        '  process.exit(1);',
                        '}',
                        '',
                    ].join('\n'),
                }),
            );
            const run = await pc.run({ MABEL_WAIT_SECONDS: '1' }, [], STUB, ['--plugins', 'none']);
            expect(run.code).toBe(1);
            expect(run.err).toContain('The old install is put back');
            expect(rawChoice(pc)).toBe(before);
            expect(fs.existsSync(record) ? fs.readFileSync(record, 'utf8') : undefined).toBe(old);
            expect(stateLeft(pc)).toEqual([]);
        },
    );

    it('PLUGINS-88: the default "all" is marked byDefault, and a list or none the player gave is not', async () => {
        withRelease();
        const first = newPc(server);
        expect((await first.run()).code).toBe(0);
        expect(JSON.parse(rawChoice(first))).toMatchObject({ ids: INDEX_IDS, byDefault: true });
        const chosen = newPc(server);
        expect((await chosen.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
        expect(rawChoice(chosen)).not.toContain('byDefault');
        const none = newPc(server);
        expect((await none.run({}, [], STUB, ['--plugins', 'none'])).code).toBe(0);
        expect(rawChoice(none)).not.toContain('byDefault');
    });

    /* what an earlier install left, with only the one named thing still in place: the default "all"
     * is written on none of them (each of the four conditions holds the line alone) */
    it.each([
        ['a version record', '.mabel-version', 'version'],
        ['the program file', 'mabel.mjs', 'program'],
        ['a recorded choice', 'plugins-wanted.json', 'choice'],
        ["the daemon's installed.json", 'installed/installed.json', 'daemon'],
    ])(
        'PLUGINS-88: %s alone stops the default "all" from being written',
        async (_name, keep, _id) => {
            withRelease();
            const pc = newPc(server);
            expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
            const data = dataDirOf(pc);
            const kept = new Map<string, string>();
            for (const rel of ['.mabel-version', 'mabel.mjs', 'plugins-wanted.json'])
                kept.set(rel, fs.readFileSync(path.join(data, rel), 'utf8'));
            for (const rel of ['.mabel-version', 'mabel.mjs', 'plugins-wanted.json'])
                fs.rmSync(path.join(data, rel));
            fs.rmSync(path.join(data, 'installed'), { recursive: true, force: true });
            fs.mkdirSync(path.join(data, 'installed'));
            if (keep === 'installed/installed.json') write(path.join(data, keep), '{}');
            else write(path.join(data, keep), kept.get(keep) ?? '');
            const run = await pc.run();
            expect(run.code, run.err).toBe(0);
            /* the file is as it was left (the recorded choice), or still not there */
            const after = fs.existsSync(wantedOf(pc)) ? rawChoice(pc) : undefined;
            expect(after, keep).toBe(keep === 'plugins-wanted.json' ? kept.get(keep) : undefined);
        },
    );

    it("PLUGINS-89: a list or none says Mabel still loads the release's plugins and nothing installed is removed", async () => {
        withRelease();
        for (const list of ['none', 'beta-game']) {
            const pc = newPc(server);
            const run = await pc.run({}, [], STUB, ['--plugins', list]);
            expect(run.code, run.err).toBe(0);
            expect(run.out).toContain(
                'Mabel still loads every plugin that came with this release, and nothing already installed is removed',
            );
        }
        /* the default says nothing of it: it is what ships */
        const plain = newPc(server);
        const run = await plain.run();
        expect(run.out).not.toContain('still loads every plugin');
    });

    it('PLUGINS-90: MABEL_PLUGINS set to nothing is refused like --plugins=, before any request', async () => {
        withRelease();
        const pc = newPc(server);
        const run = await pc.run({ MABEL_PLUGINS: '' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('--plugins needs a list of plugin ids separated by commas');
        expect(run.err).toContain('Nothing was installed.');
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('PLUGINS-27: the installer run by hand refuses a list that is not ids before it changes anything', async () => {
        withRelease();
        const pc = newPc(server);
        const node = path.join(tmp, 'by-hand-node');
        write(path.join(node, 'bin/node'), '#!/bin/sh\necho v0.0.0\n', 0o755);
        const run = await new Promise<Run>(resolve => {
            const child = spawn(
                '/bin/sh',
                [
                    path.join(LINUX, 'install-release.sh'),
                    '--node',
                    node,
                    '--node-sha256',
                    'ab',
                    '--plugins',
                    'Not An Id',
                ],
                { env: { PATH: pcTools([]), HOME: pc.home, FAKE_STATE: pc.state } },
            );
            let out = '';
            let err = '';
            child.stdout.on('data', (d: Buffer) => (out += d.toString()));
            child.stderr.on('data', (d: Buffer) => (err += d.toString()));
            child.on('close', code => resolve({ code, out, err }));
        });
        expect(run.code).toBe(1);
        expect(run.err).toContain("'Not An Id' isn't a plugin id");
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });
});

const oldStatement = (notAfter: string): string =>
    JSON.stringify({ format: 1, serial: 1, releaseKey: publicKeyText(releaseKey), notAfter });

describe('verify-release.mjs', () => {
    const tag = `v${VERSION}`;
    const check = (built: Built, nowMs = NOW) =>
        verifyRelease({ ...built.dirs, rootText: built.rootText, tag, nowMs });

    it('LINUXINSTALL-06, 07: accepts a release made as the release tools make it', () => {
        const built = build(VERSION);
        expect(check(built).version).toBe(VERSION);
    });

    it.each([
        [
            'a manifest signed by another key',
            () => ({ manifestSignedBy: otherKey }),
            "isn't signed by the release key",
        ],
        [
            'a statement signed by another key',
            () => ({ statementSignedBy: otherKey }),
            "isn't signed by the root key",
        ],
        [
            'a statement naming another release key',
            () => ({ releaseKeyInStatement: otherKey }),
            "isn't signed by the release key",
        ],
        ['a revoked release key', () => ({ releaseKeyInStatement: null }), 'was revoked'],
        [
            'an end date that is not a date',
            () => ({ statementText: oldStatement('2020-13-45') }),
            'has no end date',
        ],
        [
            'an end date no calendar has',
            () => ({ statementText: oldStatement('2027-02-31') }),
            'has no end date',
        ],
        ['a statement that ended', () => ({ notAfter: '2026-12-22' }), 'ended on 2026-12-22'],
        [
            'a manifest for another version',
            () => ({ manifestVersion: '1.2.4' }),
            'is for 1.2.4, not 1.2.3',
        ],
    ] as Array<[string, () => Tamper, string]>)(
        'LINUXINSTALL-06: refuses %s',
        (_name, tamper, message) => {
            expect(() => check(build(VERSION, tamper()))).toThrow(message);
        },
    );

    it('LINUXINSTALL-20: accepts the Linux entry of a release made as the release tools make it', () => {
        const built = build(VERSION);
        expect(
            checkLinuxManifest({
                ...built.dirs,
                rootText: built.rootText,
                version: VERSION,
                nowMs: NOW,
            }).tarball,
        ).toMatchObject({ name: `mabel-${VERSION}.tar.gz` });
    });

    it.each([
        ['a release with no Linux entry', () => ({ noLinuxEntry: true }), /no such file|ENOENT/],
        [
            'an entry signed by another key',
            () => ({ linuxSignedBy: otherKey }),
            "isn't signed by the release key",
        ],
        [
            'an entry signed as the Windows manifest (the kinds don’t stand in for each other)',
            () => ({ linuxKind: 'manifest' as const }),
            'the signature does not verify',
        ],
        [
            'an entry for another version',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, version: '1.2.4' }) }),
            'is for 1.2.4, not 1.2.3',
        ],
        [
            'another product',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    product: 'mabel-windows-tester',
                }),
            }),
            'is not a Mabel Linux entry',
        ],
        [
            'a serial above the statement’s',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, serial: 2 }) }),
            "isn't one the key statement (1) covers",
        ],
        [
            'a serial of 0',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, serial: 0 }) }),
            "isn't one the key statement",
        ],
        [
            'a format that is not 1',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, format: 2 }) }),
            'is not a Mabel Linux entry',
        ],
        [
            'a serial that is not a whole number',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, serial: 1.5 }) }),
            "isn't one the key statement",
        ],
        [
            'a serial that is a string',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, serial: '1' }) }),
            "isn't one the key statement",
        ],
        [
            'a size that is not a number',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), size: '1' },
                }),
            }),
            "isn't the size",
        ],
        [
            'an entry over 64 KB',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({ ...e, notes: 'x'.repeat(70000) }),
            }),
            'is over 65536 bytes',
        ],
        [
            'another tarball name',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), name: 'mabel-9.9.9.tar.gz' },
                }),
            }),
            'names mabel-9.9.9.tar.gz',
        ],
        [
            'another address',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), url: 'https://example.org/x.tar.gz' },
                }),
            }),
            "address isn't this release's",
        ],
        [
            'another size',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), size: 1 },
                }),
            }),
            "isn't the size",
        ],
        [
            'another sha256',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), sha256: 'a'.repeat(64) },
                }),
            }),
            'its sha256 differs',
        ],
    ] as Array<[string, () => Tamper, string | RegExp]>)(
        'LINUXINSTALL-20: refuses %s',
        (_name, tamper, message) => {
            const built = build(VERSION, tamper());
            expect(() => check(built)).toThrow(message);
        },
    );

    it('LINUXINSTALL-20: accepts an entry whose serial is below the statement’s (a renewed statement), and the very same', () => {
        const built = build(VERSION, {
            statementSerial: 2,
            linuxEntry: e => ({ ...e, serial: 1 }),
        });
        expect(() => check(built)).not.toThrow();
        expect(() =>
            check(build(VERSION, { statementSerial: 2, linuxEntry: e => ({ ...e, serial: 2 }) })),
        ).not.toThrow();
    });

    it('LINUXINSTALL-20: a signature file with a key id that is not 16 hex digits is refused without printing it', () => {
        const built = build(VERSION);
        const file = path.join(built.dirs.releaseDir, 'linux-manifest.json.sig');
        const evil = `\u001b[2Jevil`;
        write(file, JSON.stringify({ keyId: evil, signature: 'AAAA' }));
        let message = '';
        try {
            check(built);
        } catch (e) {
            message = String(e);
        }
        expect(message).toContain('malformed');
        expect(message).not.toContain(evil);
    });

    it('LINUXINSTALL-20: the checks that need nothing unpacked pass a good release and refuse a bad one', () => {
        const good = build(VERSION);
        expect(verifySigned({ ...good.dirs, rootText: good.rootText, tag, nowMs: NOW })).toEqual({
            version: VERSION,
        });
        const bad = build(VERSION, { linuxEntry: e => ({ ...e, version: '1.2.4' }) });
        expect(() =>
            verifySigned({ ...bad.dirs, rootText: bad.rootText, tag, nowMs: NOW }),
        ).toThrow('is for 1.2.4');
    });

    it('LINUXINSTALL-20: refuses a tarball changed after signing, of the same size or another', () => {
        const built = build(VERSION);
        const file = path.join(built.dirs.releaseDir, `mabel-${VERSION}.tar.gz`);
        const bytes = Buffer.from(built.downloads.get(`mabel-${VERSION}.tar.gz`)!);
        const flipped = Buffer.from(bytes);
        flipped[flipped.length >> 1] ^= 1;
        write(file, flipped);
        expect(() => check(built)).toThrow('its sha256 differs');
        write(file, Buffer.concat([bytes, Buffer.from('x')]));
        expect(() => check(built)).toThrow("isn't the size");
    });

    it('LINUXINSTALL-20: refuses an entry whose bytes changed after signing', () => {
        const built = build(VERSION);
        write(
            path.join(built.dirs.releaseDir, 'linux-manifest.json'),
            Buffer.concat([built.downloads.get('linux-manifest.json')!, Buffer.from(' ')]),
        );
        expect(() => check(built)).toThrow('the signature does not verify');
    });

    it('LINUXINSTALL-06: refuses a manifest whose bytes changed after signing, and a root key of null', () => {
        const built = build(VERSION);
        write(
            path.join(built.dirs.releaseDir, 'update-manifest.json'),
            Buffer.concat([built.downloads.get('update-manifest.json')!, Buffer.from(' ')]),
        );
        expect(() => check(built)).toThrow('the signature does not verify');
        const fresh = build('1.2.4');
        expect(() =>
            verifyRelease({
                ...fresh.dirs,
                rootText: '{ "publicKey": null }',
                tag: 'v1.2.4',
                nowMs: NOW,
            }),
        ).toThrow('no root key');
    });

    it('LINUXINSTALL-06: refuses a signature of the other kind, as the updater does (UPDATES-02)', () => {
        const built = build(VERSION, {});
        const statement = built.downloads.get('release-key.json')!;
        /* the manifest's signature over the statement's bytes must not verify as a statement */
        const asManifest = signFile('manifest', statement, rootKey);
        write(path.join(built.dirs.releaseDir, 'release-key.json.sig'), asManifest);
        expect(() => check(built)).toThrow("isn't signed by the root key");
    });

    it.each([
        [
            'a signed file changed',
            (f: string) => write(path.join(f, 'mabel.mjs'), 'evil'),
            "mabel.mjs isn't what the signed manifest says",
        ],
        [
            'a file added under web/',
            (f: string) => write(path.join(f, 'web/extra.js'), 'x'),
            "web/extra.js isn't in the signed manifest",
        ],
        [
            'a signed file removed',
            (f: string) => fs.rmSync(path.join(f, 'web/assets/app.js')),
            'is missing web/assets/app.js',
        ],
        [
            'the installer changed',
            (f: string) => write(path.join(f, 'install-release.sh'), 'rm -rf ~'),
            "install-release.sh isn't the copy in the release's tag",
        ],
        [
            'the unit changed',
            (f: string) => write(path.join(f, 'mabel.service'), '[Service]'),
            "mabel.service isn't the copy",
        ],
        [
            'the licence changed',
            (f: string) => write(path.join(f, 'LICENSE'), 'another licence'),
            "LICENSE isn't the copy in the release's tag",
        ],
        [
            'the third-party notices changed',
            (f: string) => write(path.join(f, 'THIRD_PARTY_NOTICES.md'), 'nothing here'),
            "THIRD_PARTY_NOTICES.md isn't the copy in the release's tag",
        ],
        [
            'the licence removed',
            (f: string) => fs.rmSync(path.join(f, 'LICENSE')),
            'is missing LICENSE',
        ],
        [
            'the command changed',
            (f: string) => write(path.join(f, 'bin/mabel'), '#!/bin/sh\nevil'),
            "bin/mabel isn't the copy",
        ],
        [
            'the QR printer changed',
            (f: string) => write(path.join(f, 'print-address.mjs'), 'evil'),
            "print-address.mjs isn't the copy",
        ],
        [
            'the installer removed',
            (f: string) => fs.rmSync(path.join(f, 'install-release.sh')),
            'is missing install-release.sh',
        ],
        [
            'the Node pin changed',
            (f: string) => write(path.join(f, 'node-pin'), 'v1.0.0 x y'),
            "node-pin isn't the copy",
        ],
        [
            'the Node pin removed',
            (f: string) => fs.rmSync(path.join(f, 'node-pin')),
            'is missing node-pin',
        ],
        [
            'a link added',
            (f: string) => fs.symlinkSync('/etc/passwd', path.join(f, 'web/link')),
            'is a link or a special file',
        ],
    ] as Array<[string, (folder: string) => void, string]>)(
        'LINUXINSTALL-07: refuses %s',
        (_name, change, message) => {
            expect(() => check(build(VERSION, { tree: change }))).toThrow(message);
        },
    );

    describe('LINUXINSTALL-30: the release key the tag holds', () => {
        const key = (): string => publicKeyText(releaseKey);
        const tagHolds = (serial: number, notAfter = '2027-06-01', who = key()) =>
            statementText(serial, who, notAfter);

        it('refuses a statement with a lower serial than the tag holds (a replaced key)', () => {
            const built = build(VERSION, { tagStatement: tagHolds(2) });
            expect(() => check(built)).toThrow(/serial 1\) is older than the tag's serial 2/);
        });

        it('refuses the same serial with other content, and accepts the same bytes', () => {
            expect(() =>
                check(
                    build(VERSION, {
                        tagStatement: tagHolds(1, '2027-06-01', publicKeyText(otherKey)),
                    }),
                ),
            ).toThrow(/same serial as the tag's, with other content/);
            expect(() =>
                check(build(VERSION, { tagStatement: tagHolds(1, '2027-07-01') })),
            ).toThrow(/same serial as the tag's, with other content/);
            expect(() => check(build(VERSION))).not.toThrow();
        });

        it('accepts a higher serial: a statement put on the latest release before the next tag', () => {
            expect(() =>
                check(build(VERSION, { statementSerial: 3, tagStatement: tagHolds(2) })),
            ).not.toThrow();
        });

        it("refuses a tag copy that is missing or unreadable, so the check can't be skipped", () => {
            const missing = build(VERSION);
            fs.rmSync(path.join(missing.dirs.rawDir, 'release-key.json'));
            expect(() => check(missing)).toThrow("the tag's release-key.json");
            const garbled = build(VERSION, { tagStatement: 'not json' });
            expect(() => check(garbled)).toThrow("the tag's release-key.json");
        });
    });

    it('LINUXINSTALL-07: refuses a tarball with a folder of another name or more than one', () => {
        const built = build(VERSION);
        fs.mkdirSync(path.join(built.dirs.stage, 'extra'));
        expect(() => check(built)).toThrow('not just mabel-1.2.3/');
    });

    it.each([
        ['release-key.json', 4],
        ['release-key.json.sig', 4],
        ['update-manifest.json.sig', 4],
        ['linux-manifest.json.sig', 4],
        ['linux-manifest.json', 64],
    ])('UPDATES-10: %s may hold %i KiB, as for the updater', (name, kib) => {
        const built = build('2.0.0');
        fs.writeFileSync(path.join(built.dirs.releaseDir, name), Buffer.alloc(kib * 1024 + 1, 'x'));
        expect(() =>
            verifyRelease({ ...built.dirs, rootText: built.rootText, tag: 'v2.0.0', nowMs: NOW }),
        ).toThrow(`${name} is over ${kib * 1024} bytes`);
    });

    it('LINUXINSTALL-58: the install line of the last release takes a release holding files it never heard of', async () => {
        const withNews = build('2.0.0', {
            tree: folder => {
                write(path.join(folder, 'something-of-2030/new.bin'), 'x');
                write(path.join(folder, 'new-at-the-top.mjs'), 'x');
            },
        });
        expect(() =>
            verifyRelease({
                ...withNews.dirs,
                rootText: withNews.rootText,
                tag: 'v2.0.0',
                nowMs: NOW,
            }),
        ).not.toThrow();
        server.publish(withNews);
        const pc = newPc(server);
        const line = read(REPO, 'tests/fixtures/install-line-2.6.0.sh').toString();
        const run = await pc.run({}, [], line);
        expect(run.code, run.err).toBe(0);
        expect(read(pc.home, '.local/share/mabel/.mabel-version').toString()).toBe('2.0.0\n');
    });

    it('LINUXINSTALL-07: files only Windows has, in the manifest, are ignored', () => {
        expect(() => check(build(VERSION))).not.toThrow();
    });

    it('LINUXINSTALL-16: knows every file the release list puts in the tarball', () => {
        for (const [, to] of RELEASE_FILES) {
            const rel = to === 'web' ? `${to}/x` : to;
            expect(classify(rel), to).not.toBeNull();
        }
        expect(RELEASE_FILES.map(([, to]) => to)).toEqual(
            expect.arrayContaining(['install-release.sh', 'print-address.mjs', 'node-pin']),
        );
        for (const rel of Object.keys(TAG_COPIES)) expect(classify(rel)).toBe('tag');
        expect(classify('anything-else.sh')).toBeNull();
    });

    it('LINUXINSTALL-19: agrees with the release tools about the signed format', () => {
        const bytes = Buffer.from('some bytes');
        const sig = signFile('manifest', bytes, releaseKey);
        expect(() => verifyFile('manifest', bytes, sig, publicKeyText(releaseKey))).not.toThrow();
        expect(SIGNED_KINDS).toEqual({
            statement: 'mabel-release-key-v1',
            manifest: 'mabel-update-manifest-v1',
            linuxManifest: 'mabel-linux-manifest-v1',
        });
        /* both copies hold the same kinds an installer reads: the installer never verifies the plugin
         * list, so its copy leaves that one label out and the tools' copy has it */
        const { pluginList, ...readByAnInstaller } = TOOL_KINDS;
        expect(pluginList).toBe('mabel-plugin-list-v1');
        expect(SIGNED_KINDS).toEqual(readByAnInstaller);
        const entry = Buffer.from('{}');
        const linuxSig = signFile('linuxManifest', entry, releaseKey);
        expect(() =>
            verifyFile('linuxManifest', entry, linuxSig, publicKeyText(releaseKey)),
        ).not.toThrow();
        expect(() => verifyFile('manifest', entry, linuxSig, publicKeyText(releaseKey))).toThrow(
            /does not verify/,
        );
    });
});

describe('the files the install is made of', () => {
    it("LINUXINSTALL-17: the Linux Node pin is the Windows pin file's linux entry", () => {
        const pin = JSON.parse(
            fs.readFileSync(path.join(REPO, 'deploy/windows/node.json'), 'utf8'),
        ) as {
            version: string;
            linux: { file: string; sha256: string };
        };
        expect(fs.readFileSync(path.join(LINUX, 'node-pin'), 'utf8')).toBe(
            `${pin.version} ${pin.linux.file} ${pin.linux.sha256}\n`,
        );
    });

    it('LINUXINSTALL-18: print-address.mjs is what its builder makes', async () => {
        expect(fs.readFileSync(path.join(LINUX, 'print-address.mjs'), 'utf8')).toBe(
            await printAddressBundle(REPO),
        );
    });

    it('LINUXINSTALL-12: draws the QR for the "If that doesn\'t open" link only, and only an http IPv4 link', () => {
        const run = (text: string) =>
            execFileSync(process.execPath, [path.join(LINUX, 'print-address.mjs')], {
                input: text,
                encoding: 'utf8',
            });
        expect(decodeQr(run(`  If that doesn't open: ${ADDRESS}\n`))).toBe(ADDRESS);
        /* the .local link is the "set up" link: Android can't resolve it, so it is never the QR */
        expect(run('  Set up a phone or tablet: http://pc.local:4310/\n')).toContain(
            'no home-network address',
        );
        for (const hostile of [
            "If that doesn't open: http://evil.example/\u001b[2J",
            "If that doesn't open: https://192.168.1.250:4310/",
            "If that doesn't open: javascript:alert(1)",
        ])
            expect(run(hostile), hostile).toContain('no home-network address');
    });
});
