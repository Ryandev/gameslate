import { LinuxResultSchema, type LinuxResult } from '@mabelguide/sdk';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    linuxRelease,
    nodePin,
    NODE_URL,
    publishLinuxRelease,
    type LinuxRelease,
} from '../testing/linux-release.js';
import { packReproducibleTarGz } from '../../../../tools/reproducible-tar.mjs';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import { newKey, statementFile } from '../testing/tester-release.js';
import { LinuxUpdater, type GameAnswer, type LinuxUpdaterOptions } from './linux-updater.js';

/* docs/specs/linux-install.md, "Updating itself": the updater over a fake GitHub and a fake installer.
 * tests/linux-update.test.ts runs it with the real installer. */

const NOW = Date.parse('2027-01-02T12:00:00Z');
const INSTALLED_NODE = Buffer.from('the Node that is installed');
const OTHER_NODE = Buffer.from('another Node');
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-linux-updater-'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
});

/* Mabel 2.6.0 installed, and an installer that ends as the test says: by default it puts the version in */
function setup(change: Partial<LinuxUpdaterOptions> = {}) {
    const dataDir = path.join(dir, 'mabel');
    const requestDir = path.join(dir, 'run');
    fs.mkdirSync(path.join(dataDir, 'node'), { recursive: true });
    fs.mkdirSync(requestDir);
    fs.writeFileSync(path.join(dataDir, '.mabel-version'), '2.6.0\n');
    fs.writeFileSync(path.join(dataDir, 'node/.mabel-node-sha256'), `${sha256(INSTALLED_NODE)}\n`);
    const routes = new Map<string, FakeRoute>();
    const net = fakeFetch(routes);
    const keys = { root: newKey(), release: newKey() };
    const pc = {
        /* what the installer does, and what it ends with */
        install: (version: string): number | null => {
            fs.writeFileSync(path.join(dataDir, '.mabel-version'), `${version}\n`);
            return 0;
        },
        recover: (): number | null => 0,
        game: { reading: false } as GameAnswer,
        isSwitchOn: () => true,
    };
    const ran: string[][] = [];
    const steps: string[] = [];
    const resultFile = path.join(dataDir, 'update/result.json');
    const result = (): LinuxResult =>
        LinuxResultSchema.parse(JSON.parse(fs.readFileSync(resultFile, 'utf8')));
    const noteStep = () => {
        if (!fs.existsSync(resultFile)) return;
        const { outcome } = result();
        if (outcome.kind === 'working' && steps.at(-1) !== outcome.step) steps.push(outcome.step);
    };
    const fetch = (url: string) => {
        noteStep();
        return net.fetch(url);
    };
    const options: LinuxUpdaterOptions = {
        dataDir,
        requestDir,
        ownVersion: '2.6.0',
        rootKey: keys.root.publicKey,
        floor: null,
        now: () => NOW,
        fetch,
        fetchLarge: fetch,
        askGame: () => Promise.resolve(pc.game),
        isSwitchOn: () => pc.isSwitchOn(),
        run: (program, args) => {
            noteStep();
            ran.push([program, ...args]);
            if (program === 'tar') return Promise.resolve(0);
            if (args.includes('--recover')) return Promise.resolve(pc.recover());
            const version = fs.readFileSync(
                path.join(path.dirname(args[0] ?? ''), 'version'),
                'utf8',
            );
            return Promise.resolve(pc.install(version));
        },
        ...change,
    };
    const release = (version: string, files: Record<string, string> = {}): LinuxRelease =>
        linuxRelease({ dir, pack: packReproducibleTarGz }, version, {
            'install-release.sh': '#!/bin/sh\n',
            'node-pin': nodePin(INSTALLED_NODE),
            version,
            ...files,
        });
    const publish = (made: LinuxRelease, more = {}) =>
        publishLinuxRelease(routes, made, { ...keys, ...more });
    const ask = (name: string) => fs.writeFileSync(path.join(requestDir, name), '');
    const run = async (request?: 'update-now' | 'update-when-idle') => {
        if (request) ask(request);
        await new LinuxUpdater(options).run();
        return fs.existsSync(resultFile) ? result().outcome : null;
    };
    return { dataDir, options, routes, net, keys, pc, ran, steps, result, release, publish, run };
}
const installers = (ran: string[][]): string[][] => ran.filter(call => call[0] === 'sh');
const putBack = (why: string) => ({ kind: 'put-back', version: '2.7.0', why });
const inUpdate = (dataDir: string, name: string) => path.join(dataDir, 'update', name);

describe('an update that was asked for', () => {
    it('LINUXINSTALL-60, 65: a tap installs the newest signed release with its own installer, and says each step', async () => {
        const s = setup();
        s.publish(s.release('2.7.0', { 'something-of-2030': 'x' }));
        expect(await s.run('update-now')).toEqual({
            kind: 'installed',
            version: '2.7.0',
            from: '2.6.0',
        });
        expect(s.steps).toEqual(['checking', 'downloading', 'installing']);
        expect(s.result()).toMatchObject({ format: 1, at: NOW, asked: 'now', installed: '2.7.0' });
        expect(s.ran).toEqual([
            [
                'sh',
                inUpdate(s.dataDir, 'work/mabel-2.7.0/install-release.sh'),
                '--update',
                '--node',
                path.join(s.dataDir, 'node'),
                '--node-sha256',
                sha256(INSTALLED_NODE),
            ],
        ]);
        /* the next one finds nothing newer, and nothing was asked the time after that */
        expect(await s.run('update-when-idle')).toEqual({ kind: 'up-to-date' });
        expect(s.result().asked).toBe('idle');
        const asked = s.net.requests.length;
        await s.run();
        expect(s.net.requests).toHaveLength(asked);
        expect(s.ran).toHaveLength(1);
    });

    it('LINUXINSTALL-61: its folder is emptied at the start and the end, and only its own user can open it', async () => {
        const s = setup();
        const left = inUpdate(s.dataDir, 'work/left-by-a-stop');
        fs.mkdirSync(path.dirname(left), { recursive: true });
        fs.writeFileSync(left, 'x');
        s.publish(s.release('2.7.0'));
        let atInstall: string[] = [];
        s.pc.install = () => {
            atInstall = fs.readdirSync(inUpdate(s.dataDir, 'work'));
            return 10;
        };
        expect(await s.run('update-now')).toEqual({ kind: 'failed', reason: 'internal' });
        expect(atInstall).toEqual(['mabel-2.7.0']);
        expect(fs.readdirSync(inUpdate(s.dataDir, '')).sort()).toEqual([
            'result.json',
            'statement.json',
        ]);
        s.routes.clear();
        fs.mkdirSync(path.dirname(left));
        expect(await s.run('update-now')).toEqual({ kind: 'failed', reason: 'unreachable' });
        expect(fs.existsSync(path.dirname(left))).toBe(false);
    });

    it('LINUXINSTALL-60: an older release is refused; an install with no key, or not made by the installer, updates nothing', async () => {
        const s = setup();
        s.publish(s.release('2.5.9'));
        expect(await s.run('update-now')).toEqual({ kind: 'refused', reason: 'older-version' });
        s.publish(s.release('2.7.0'));
        const noKey = new LinuxUpdater({ ...s.options, rootKey: null });
        fs.writeFileSync(path.join(s.options.requestDir, 'update-now'), '');
        const asked = s.net.requests.length;
        await noKey.run();
        expect(s.result().outcome).toEqual({ kind: 'off', reason: 'no-key' });
        fs.rmSync(path.join(s.dataDir, '.mabel-version'));
        expect(await s.run('update-now')).toEqual({ kind: 'off', reason: 'not-a-release' });
        expect(s.net.requests).toHaveLength(asked);
        expect(s.ran).toEqual([]);
    });
});

describe('the checks', () => {
    type World = ReturnType<typeof setup>;
    const changedEntry = (s: World, change: Record<string, unknown>) => {
        const made = s.release('2.7.0');
        s.publish({ ...made, entry: { ...made.entry, ...change } });
    };
    it.each<[string, string, (s: World) => void]>([
        [
            'a statement the root key didn’t sign',
            'statement-signature',
            s => s.publish(s.release('2.7.0'), { root: newKey() }),
        ],
        [
            'a statement that has ended',
            'statement-expired',
            s =>
                s.publish(s.release('2.7.0'), {
                    statement: statementFile(1, s.keys.release.publicKey, '2026-12-31'),
                }),
        ],
        [
            'a revoked release key',
            'no-release-key',
            s => s.publish(s.release('2.7.0'), { statement: statementFile(2, null) }),
        ],
        [
            'an entry another key signed',
            'manifest-signature',
            s => s.publish(s.release('2.7.0'), { entrySigner: newKey() }),
        ],
        [
            'an entry of another product',
            'manifest-invalid',
            s => changedEntry(s, { product: 'mabel' }),
        ],
        [
            'an entry made under a newer statement',
            'manifest-invalid',
            s => changedEntry(s, { serial: 2 }),
        ],
        [
            'an entry that names another address',
            'manifest-invalid',
            s => {
                const made = s.release('2.7.0');
                made.entry.tarball.url =
                    'https://github.com/somebody/else/releases/download/a.tar.gz';
                s.publish(made);
            },
        ],
        [
            'a tarball changed after it was signed',
            'zip-mismatch',
            s => {
                const made = s.release('2.7.0');
                const changed = Buffer.from(made.tarball);
                changed[changed.length - 1] = (changed.at(-1) ?? 0) ^ 1;
                s.publish({ ...made, tarball: changed });
            },
        ],
        [
            'a tarball longer than it says',
            'too-large',
            s => {
                const made = s.release('2.7.0');
                s.publish({ ...made, tarball: Buffer.concat([made.tarball, Buffer.from('x')]) });
            },
        ],
        [
            'a tarball with no installer',
            'files-mismatch',
            s =>
                s.publish(
                    linuxRelease({ dir, pack: packReproducibleTarGz }, '2.7.0', {
                        'node-pin': nodePin(INSTALLED_NODE),
                    }),
                ),
        ],
    ])('LINUXINSTALL-60: refuses %s, and runs nothing', async (_what, reason, publish) => {
        const s = setup();
        publish(s);
        expect(await s.run('update-now')).toEqual({ kind: 'refused', reason });
        expect(s.ran).toEqual([]);
        expect(s.result().installed).toBe('2.6.0');
        expect(fs.existsSync(inUpdate(s.dataDir, 'work'))).toBe(false);
    });

    it('LINUXINSTALL-60: an entry with fields this Mabel doesn’t know is taken', async () => {
        const s = setup();
        changedEntry(s, { somethingOf2030: true });
        expect(await s.run('update-now')).toMatchObject({ kind: 'installed' });
    });

    it('LINUXINSTALL-62: an older key statement than the newest it saw, or than the built-in floor, is refused', async () => {
        const s = setup();
        const second = statementFile(2, s.keys.release.publicKey);
        s.publish(s.release('2.6.0'), { statement: second });
        expect(await s.run('update-now')).toEqual({ kind: 'up-to-date' });
        s.publish(s.release('2.7.0'));
        expect(await s.run('update-now')).toEqual({ kind: 'refused', reason: 'statement-older' });
        fs.rmSync(inUpdate(s.dataDir, 'statement.json'));
        const floored = { ...s.options, floor: { serial: 2, sha256: sha256(second) } };
        fs.writeFileSync(path.join(s.options.requestDir, 'update-now'), '');
        await new LinuxUpdater(floored).run();
        expect(s.result().outcome).toEqual({ kind: 'refused', reason: 'statement-older' });
        expect(s.ran).toEqual([]);
    });

    it('LINUXINSTALL-62: a record it can’t read stops updates, is said, and is left as it is; Mabel’s own is never read', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        /* the record the boxed-in Mabel keeps, which would refuse this statement */
        const mabels = path.join(s.dataDir, 'installed/statement.json');
        fs.mkdirSync(path.dirname(mabels));
        const newer = { format: 1, serial: 9, sha256: 'a'.repeat(64), keyId: null };
        fs.writeFileSync(mabels, JSON.stringify(newer));
        const own = inUpdate(s.dataDir, 'statement.json');
        fs.mkdirSync(path.dirname(own));
        fs.writeFileSync(own, 'cut sho');
        expect(await s.run('update-now')).toEqual({ kind: 'off', reason: 'record-unreadable' });
        expect(s.net.requests).toEqual([]);
        expect(fs.readFileSync(own, 'utf8')).toBe('cut sho');
        fs.rmSync(own);
        expect(await s.run('update-now')).toMatchObject({ kind: 'installed' });
        expect(JSON.parse(fs.readFileSync(own, 'utf8'))).toMatchObject({ serial: 1 });
    });
});

describe('the Node a release is installed with', () => {
    const nodeFetches = (s: ReturnType<typeof setup>) =>
        s.net.requests.filter(url => url.startsWith('https://nodejs.org'));

    it('LINUXINSTALL-59: is downloaded only when the signed pin isn’t the installed one, checked, then unpacked', async () => {
        const s = setup();
        s.routes.set(NODE_URL, OTHER_NODE);
        s.publish(s.release('2.7.0'));
        await s.run('update-now');
        expect(nodeFetches(s)).toEqual([]);
        s.publish(s.release('2.8.0', { 'node-pin': nodePin(OTHER_NODE) }));
        expect(await s.run('update-now')).toMatchObject({ kind: 'installed', version: '2.8.0' });
        expect(nodeFetches(s)).toEqual([NODE_URL]);
        const node = inUpdate(s.dataDir, 'work/node');
        expect(s.ran.at(-2)).toEqual([
            'tar',
            '-xzf',
            inUpdate(s.dataDir, `work/${path.basename(NODE_URL)}`),
            '--strip-components=1',
            '-C',
            node,
        ]);
        expect(s.ran.at(-1)?.slice(2)).toEqual([
            '--update',
            '--node',
            node,
            '--node-sha256',
            sha256(OTHER_NODE),
        ]);
    });

    it.each<[string, FakeRoute | undefined, object]>([
        ['another file', Buffer.from('evil'), { kind: 'refused', reason: 'zip-mismatch' }],
        [
            'a redirect',
            { location: 'https://example.com/' },
            { kind: 'failed', reason: 'unreachable' },
        ],
        ['nothing', undefined, { kind: 'failed', reason: 'unreachable' }],
    ])('LINUXINSTALL-59: %s in its place is never unpacked', async (_what, route, outcome) => {
        const s = setup();
        if (route !== undefined) s.routes.set(NODE_URL, route);
        s.publish(s.release('2.7.0', { 'node-pin': nodePin(OTHER_NODE) }));
        expect(await s.run('update-now')).toEqual(outcome);
        expect(s.ran).toEqual([]);
    });

    it.each([
        ['cut short', 'v24.24.0 node-v24.24.0-linux-x64.tar.gz\n'],
        ['of another file', nodePin(OTHER_NODE).replace('linux-x64', 'linux-arm64')],
        ['with a path in it', nodePin(OTHER_NODE).replace('v24.24.0 ', '../v24.24.0 ')],
        ['with a second line', `${nodePin(OTHER_NODE)}more\n`],
    ])('LINUXINSTALL-59: a pin %s is refused', async (_what, pin) => {
        const s = setup();
        s.publish(s.release('2.7.0', { 'node-pin': pin }));
        expect(await s.run('update-now')).toEqual({ kind: 'refused', reason: 'files-mismatch' });
        expect(nodeFetches(s)).toEqual([]);
    });

    it('LINUXINSTALL-59: a tarball with no pin is refused', async () => {
        const s = setup();
        s.publish(
            linuxRelease({ dir, pack: packReproducibleTarGz }, '2.7.0', {
                'install-release.sh': '',
            }),
        );
        expect(await s.run('update-now')).toEqual({ kind: 'refused', reason: 'files-mismatch' });
    });
});

describe('a version that was put back', () => {
    it('LINUXINSTALL-63: the switch leaves it and older ones alone; a tap tries it; a newer one installs', async () => {
        const s = setup();
        const working = s.pc.install;
        s.pc.install = () => 11;
        s.publish(s.release('2.7.1'));
        expect(await s.run('update-when-idle')).toEqual({
            kind: 'put-back',
            version: '2.7.1',
            why: 'failed',
        });
        expect(await s.run('update-when-idle')).toEqual({ kind: 'held', version: '2.7.1' });
        s.publish(s.release('2.7.0'));
        expect(await s.run('update-when-idle')).toEqual({ kind: 'held', version: '2.7.0' });
        expect(installers(s.ran)).toHaveLength(1);
        /* held again by a tap of the older one: the newer stays held */
        expect(await s.run('update-now')).toMatchObject({ kind: 'put-back', version: '2.7.0' });
        s.publish(s.release('2.7.1'));
        expect(await s.run('update-when-idle')).toMatchObject({ kind: 'held' });
        s.pc.install = working;
        s.publish(s.release('2.8.0'));
        expect(await s.run('update-when-idle')).toMatchObject({ kind: 'installed' });
    });

    it.each([
        [15, 'crashed'],
        [16, 'no-answer'],
    ])(
        'LINUXINSTALL-57, 63: put back with code %i, the result says "%s", and the switch leaves it alone',
        async (code, why) => {
            const s = setup();
            s.pc.install = () => code;
            s.publish(s.release('2.7.0'));
            expect(await s.run('update-when-idle')).toEqual(putBack(why));
            expect(await s.run('update-when-idle')).toEqual({ kind: 'held', version: '2.7.0' });
        },
    );

    it('LINUXINSTALL-63: which one it was can’t be read: the switch installs nothing, and the record stays', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        const held = inUpdate(s.dataDir, 'held.json');
        fs.mkdirSync(path.dirname(held));
        fs.writeFileSync(held, '{}');
        expect(await s.run('update-when-idle')).toEqual({
            kind: 'off',
            reason: 'record-unreadable',
        });
        expect(s.ran).toEqual([]);
        expect(fs.readFileSync(held, 'utf8')).toBe('{}');
    });
});

describe('the switch, turned off while its update is fetched', () => {
    it.each([
        ['off', () => false],
        [
            'unreadable',
            () => {
                throw new Error('no switch to read');
            },
        ],
    ])(
        'LINUXINSTALL-64: %s just before the swap, nothing is installed, a game or none; a tap installs all the same',
        async (_saved, isSwitchOn) => {
            const s = setup();
            s.publish(s.release('2.7.0'));
            s.pc.isSwitchOn = () => {
                /* asked once everything is fetched and checked, not before */
                expect(s.steps.at(-1)).toBe('downloading');
                return isSwitchOn();
            };
            for (const game of [{ reading: false }, { reading: true }, null]) {
                s.pc.game = game;
                expect(await s.run('update-when-idle')).toEqual({
                    kind: 'switched-off',
                    version: '2.7.0',
                });
            }
            expect(installers(s.ran)).toEqual([]);
            expect(await s.run('update-now')).toMatchObject({ kind: 'installed' });
        },
    );
});

describe('a game that is being read', () => {
    it('LINUXINSTALL-64: the switch asks after the download, just before the installer, and waits; a tap doesn’t ask', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        s.pc.game = { reading: true };
        let asked = 0;
        s.options.askGame = () => {
            asked++;
            expect(fs.existsSync(inUpdate(s.dataDir, 'work/mabel-2.7.0/install-release.sh'))).toBe(
                true,
            );
            return Promise.resolve(s.pc.game);
        };
        expect(await s.run('update-when-idle')).toEqual({ kind: 'game-running', version: '2.7.0' });
        s.pc.game = null;
        expect(await s.run('update-when-idle')).toEqual({ kind: 'failed', reason: 'no-answer' });
        expect(s.ran).toEqual([]);
        expect(asked).toBe(2);
        s.pc.game = { reading: true };
        expect(await s.run('update-now')).toMatchObject({ kind: 'installed' });
        expect(asked).toBe(2);
    });

    it('LINUXINSTALL-64: with none, the switch installs', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        expect(await s.run('update-when-idle')).toMatchObject({ kind: 'installed' });
    });
});

describe('how the installer ended', () => {
    const openSwap = (s: ReturnType<typeof setup>) => {
        fs.mkdirSync(path.join(s.dataDir, '.swap'));
        fs.writeFileSync(path.join(s.dataDir, '.swap/mark'), '');
    };
    const closeSwap = (s: ReturnType<typeof setup>) =>
        fs.rmSync(path.join(s.dataDir, '.swap'), { recursive: true });
    const half = { kind: 'half-installed', version: '2.7.0' };

    it.each([
        [13, { kind: 'failed', reason: 'busy' }],
        [14, { kind: 'failed', reason: 'no-answer' }],
        [10, { kind: 'failed', reason: 'internal' }],
        [11, putBack('failed')],
        [99, putBack('failed')],
        [null, putBack('failed')],
    ])('LINUXINSTALL-65: %s is said, and nothing is left to close', async (code, outcome) => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        s.pc.install = () => code;
        expect(await s.run('update-now')).toEqual(outcome);
        expect(fs.existsSync(inUpdate(s.dataDir, 'attempt.json'))).toBe(false);
        expect(await s.run()).toEqual(outcome);
    });

    it('LINUXINSTALL-65: an installer that was killed with its swap open is put back at once; one killed after it is installed', async () => {
        const s = setup();
        const working = s.pc.install;
        s.publish(s.release('2.7.0'));
        s.pc.install = () => {
            openSwap(s);
            return null;
        };
        s.pc.recover = () => {
            closeSwap(s);
            return 0;
        };
        expect(await s.run('update-now')).toEqual(putBack('failed'));
        expect(s.ran.at(-1)).toEqual([
            'sh',
            path.join(s.dataDir, '.swap/install-release.sh'),
            '--recover',
        ]);
        s.pc.install = version => {
            working(version);
            return null;
        };
        expect(await s.run('update-now')).toMatchObject({ kind: 'installed', version: '2.7.0' });
    });

    it('LINUXINSTALL-65, 72: a half that stays is said and not built on, until a login has put it right', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        s.pc.install = () => {
            openSwap(s);
            fs.rmSync(path.join(s.dataDir, '.mabel-version'));
            return 12;
        };
        expect(await s.run('update-now')).toEqual(half);
        const asked = s.net.requests.length;
        expect(await s.run('update-now')).toEqual(half);
        expect(s.result().installed).toBe('2.6.0');
        expect(s.net.requests).toHaveLength(asked);
        /* the login's recovery worked */
        closeSwap(s);
        fs.writeFileSync(path.join(s.dataDir, '.mabel-version'), '2.6.0\n');
        expect(await s.run()).toEqual(putBack('interrupted'));
        expect(await s.run('update-when-idle')).toEqual({ kind: 'held', version: '2.7.0' });
    });

    it('LINUXINSTALL-65: a stop is closed at the next run, by what is on the disk, and installs nothing that wasn’t asked for', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        const at = inUpdate(s.dataDir, 'attempt.json');
        const attempt = { format: 1, asked: 'idle', version: '2.7.0', from: '2.6.0' };
        const working = { kind: 'working', step: 'installing', version: '2.7.0' };
        /* what a power cut during the install leaves, with `version` in place */
        const leave = (version: string) => {
            fs.writeFileSync(path.join(s.dataDir, '.mabel-version'), `${version}\n`);
            fs.mkdirSync(path.dirname(at), { recursive: true });
            fs.writeFileSync(at, JSON.stringify(attempt));
            const said = {
                format: 1,
                at: NOW,
                asked: 'idle',
                installed: '2.6.0',
                outcome: working,
            };
            fs.writeFileSync(inUpdate(s.dataDir, 'result.json'), JSON.stringify(said));
        };
        leave('2.7.0');
        expect(await s.run()).toEqual({ kind: 'installed', version: '2.7.0', from: '2.6.0' });
        expect(s.result()).toMatchObject({ asked: 'idle', installed: '2.7.0' });
        leave('2.6.0');
        expect(await s.run()).toEqual(putBack('interrupted'));
        expect(fs.existsSync(inUpdate(s.dataDir, 'held.json'))).toBe(false);
        /* stopped before there was anything to install */
        leave('2.6.0');
        fs.rmSync(at);
        fs.mkdirSync(inUpdate(s.dataDir, 'work'));
        expect(await s.run()).toEqual({ kind: 'failed', reason: 'internal' });
        expect(fs.existsSync(inUpdate(s.dataDir, 'work'))).toBe(false);
        expect(s.net.requests).toEqual([]);
        expect(s.ran).toEqual([]);
    });
});

it('LINUXINSTALL-65: an update that was in, and that a login put back, no longer says it is installed', async () => {
    const s = setup();
    s.publish(s.release('2.7.0'));
    expect(await s.run('update-now')).toMatchObject({ kind: 'installed', version: '2.7.0' });
    expect(await s.run()).toMatchObject({ kind: 'installed' });
    fs.writeFileSync(path.join(s.dataDir, '.mabel-version'), '2.6.0\n');
    expect(await s.run()).toEqual(putBack('interrupted'));
});

describe('an update that a logout, a shutdown or a hang stops', () => {
    /* what it leaves, and the next run, which says how it ended */
    const stopped = async (s: ReturnType<typeof setup>, version: string) => {
        fs.mkdirSync(inUpdate(s.dataDir, ''), { recursive: true });
        fs.writeFileSync(
            inUpdate(s.dataDir, 'attempt.json'),
            JSON.stringify({ format: 1, asked: 'idle', version, from: '2.6.0' }),
        );
        return s.run();
    };

    it('LINUXINSTALL-63: the switch tries it again after the first time, and leaves it after the second', async () => {
        const s = setup();
        s.pc.install = () => 10;
        s.publish(s.release('2.7.0'));
        expect(await stopped(s, '2.7.0')).toEqual(putBack('interrupted'));
        expect(await s.run('update-when-idle')).toEqual({ kind: 'failed', reason: 'internal' });
        expect(installers(s.ran)).toHaveLength(1);
        expect(await stopped(s, '2.7.0')).toEqual(putBack('interrupted'));
        expect(await s.run('update-when-idle')).toEqual({ kind: 'held', version: '2.7.0' });
        expect(installers(s.ran)).toHaveLength(1);
    });

    it('LINUXINSTALL-63: each version has a count of its own, and an unreadable count starts again', async () => {
        const s = setup();
        const held = inUpdate(s.dataDir, 'held.json');
        await stopped(s, '2.7.0');
        await stopped(s, '2.7.1');
        expect(fs.existsSync(held)).toBe(false);
        fs.writeFileSync(inUpdate(s.dataDir, 'interrupted.json'), 'x');
        expect(await stopped(s, '2.7.1')).toMatchObject({ kind: 'put-back', version: '2.7.1' });
        expect(fs.existsSync(held)).toBe(false);
        await stopped(s, '2.7.1');
        expect(fs.existsSync(held)).toBe(true);
    });

    it('LINUXINSTALL-63: the record of the try is gone before the stop is counted, so no stop counts twice', async () => {
        const s = setup();
        const real = fs.writeFileSync;
        const tries: boolean[] = [];
        vi.spyOn(fs, 'writeFileSync').mockImplementation((file, data, options) => {
            if (String(file).endsWith('interrupted.json.new'))
                tries.push(fs.existsSync(inUpdate(s.dataDir, 'attempt.json')));
            real(file, data, options);
        });
        await stopped(s, '2.7.0');
        expect(tries).toEqual([false]);
    });
});

describe('a disk or a record that fails', () => {
    /* the disk is full as long as something is in the work folder */
    const fullWhileDownloadsStay = (s: ReturnType<typeof setup>) => {
        const real = fs.writeFileSync;
        vi.spyOn(fs, 'writeFileSync').mockImplementation((file, data, options) => {
            const work = inUpdate(s.dataDir, 'work');
            const toResult = String(file).endsWith('result.json.new');
            if (toResult && fs.existsSync(work) && fs.readdirSync(work).length > 0)
                throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
            real(file, data, options);
        });
    };

    it('LINUXINSTALL-61, 65: on a full disk the downloads go first, so that the result has room', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        fullWhileDownloadsStay(s);
        expect(await s.run('update-now')).toEqual({ kind: 'failed', reason: 'disk' });
        expect(fs.existsSync(inUpdate(s.dataDir, 'work'))).toBe(false);
    });

    it('LINUXINSTALL-61, 65: what a stopped run downloaded goes before how it ended is written', async () => {
        const s = setup();
        fs.mkdirSync(inUpdate(s.dataDir, 'work'), { recursive: true });
        fs.writeFileSync(inUpdate(s.dataDir, 'work/download'), 'x');
        fs.writeFileSync(
            inUpdate(s.dataDir, 'attempt.json'),
            JSON.stringify({ format: 1, asked: 'now', version: '2.7.0', from: '2.6.0' }),
        );
        fullWhileDownloadsStay(s);
        expect(await s.run()).toEqual({ kind: 'put-back', version: '2.7.0', why: 'interrupted' });
    });

    it('LINUXINSTALL-65: a Node that doesn’t unpack is a full disk', async () => {
        const s = setup();
        s.publish(s.release('2.7.0', { 'node-pin': nodePin(OTHER_NODE) }));
        s.routes.set(NODE_URL, OTHER_NODE);
        const run = s.options.run;
        s.options.run = (program, args) =>
            program === 'tar' ? Promise.resolve(2) : run(program, args);
        expect(await s.run('update-now')).toEqual({ kind: 'failed', reason: 'disk' });
        expect(installers(s.ran)).toEqual([]);
    });

    it('LINUXINSTALL-63: an unreadable record of what was put back stops the switch, and a tap goes on and mends it', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        fs.mkdirSync(inUpdate(s.dataDir, ''), { recursive: true });
        fs.writeFileSync(inUpdate(s.dataDir, 'held.json'), 'x');
        const off = { kind: 'off', reason: 'record-unreadable' };
        expect(await s.run('update-when-idle')).toEqual(off);
        s.pc.install = () => 11;
        expect(await s.run('update-now')).toMatchObject({ kind: 'put-back', version: '2.7.0' });
        expect(await s.run('update-when-idle')).toEqual({ kind: 'held', version: '2.7.0' });
    });

    it('LINUXINSTALL-63, 65: one that becomes unreadable meanwhile changes nothing in how the update ended', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        s.pc.install = () => {
            fs.writeFileSync(inUpdate(s.dataDir, 'held.json'), 'x');
            return 11;
        };
        expect(await s.run('update-now')).toEqual({
            kind: 'put-back',
            version: '2.7.0',
            why: 'failed',
        });
        expect(await s.run('update-when-idle')).toEqual({ kind: 'held', version: '2.7.0' });
        /* and after a stop: said once, and the next run goes on */
        fs.writeFileSync(
            inUpdate(s.dataDir, 'attempt.json'),
            JSON.stringify({ format: 1, asked: 'idle', version: '2.7.0', from: '2.6.0' }),
        );
        expect(await s.run()).toEqual({ kind: 'put-back', version: '2.7.0', why: 'interrupted' });
        expect(fs.existsSync(inUpdate(s.dataDir, 'attempt.json'))).toBe(false);
    });

    it('LINUXINSTALL-65: an unreadable record of the last try is dropped, and a result left at “working” is closed', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        await s.run('update-now');
        const working = {
            ...s.result(),
            outcome: { kind: 'working', step: 'checking', version: null },
        };
        fs.writeFileSync(inUpdate(s.dataDir, 'result.json'), JSON.stringify(working));
        fs.writeFileSync(inUpdate(s.dataDir, 'attempt.json'), 'x');
        expect(await s.run()).toEqual({ kind: 'failed', reason: 'internal' });
        expect(fs.existsSync(inUpdate(s.dataDir, 'attempt.json'))).toBe(false);
    });

    it('LINUXINSTALL-61: only its own user can open the folder, or the downloads in it', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        const modes: number[] = [];
        s.pc.install = () => {
            for (const name of ['', 'work'])
                modes.push(fs.statSync(inUpdate(s.dataDir, name)).mode & 0o777);
            return 10;
        };
        await s.run('update-now');
        expect(modes).toEqual([0o700, 0o700]);
    });

    it('LINUXINSTALL-66: a request that can’t be taken away installs nothing and is said, after how the last one ended', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'));
        fs.mkdirSync(path.join(s.options.requestDir, 'update-now/inside'), { recursive: true });
        fs.mkdirSync(inUpdate(s.dataDir, ''), { recursive: true });
        fs.writeFileSync(
            inUpdate(s.dataDir, 'attempt.json'),
            JSON.stringify({ format: 1, asked: 'now', version: '2.7.0', from: '2.6.0' }),
        );
        expect(await s.run()).toEqual({ kind: 'failed', reason: 'internal' });
        expect(s.net.requests).toEqual([]);
        expect(fs.existsSync(inUpdate(s.dataDir, 'attempt.json'))).toBe(false);
    });

    it('UPDATES-10: a statement over 4 KiB is refused', async () => {
        const s = setup();
        s.publish(s.release('2.7.0'), { statement: Buffer.alloc(4097, 'x') });
        expect(await s.run('update-now')).toEqual({ kind: 'refused', reason: 'too-large' });
    });
});
