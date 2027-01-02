import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
    fileGrantPermissions,
    pluginFileGrants,
    PluginManifestSchema,
    type FileGrant,
} from '@mabelguide/sdk';
import { checkManifest, checkStatement } from '../packages/daemon/src/updates/signed-files.js';
import { zipEntries } from '../tools/package-windows-tester.mjs';
import {
    aDayOn,
    addedConsents,
    asIfOff,
    behindTheList,
    consentsIn,
    fileAskKey,
    fileKeysOf,
    firstCheck,
    namedNewest,
    type ManifestPart,
    type PluginNow,
} from '../tools/windows-path-follow.mjs';
import {
    answerWith,
    askedHere,
    looksIn,
    MADE_UP_FOLDER,
    MADE_UP_REPO,
    ownReleaseFile,
    requestsIn,
} from '../tools/windows-path-github.mjs';
import { saysNoUpdates } from '../tools/windows-path-updates-page.mjs';
import {
    listOlderPlugin,
    makeThrowawayKeys,
    OLDER_PLUGIN,
    publishHere,
    stampCheckout,
    TEST_NOTES,
} from '../tools/windows-path-throwaway.mjs';
import { publicKeyText } from '../tools/update-signing.mjs';

/*
 * What the Windows path run of the next release judges and makes (docs/specs/windows.md, WINDOWS-30
 * to 33). The run itself needs a Windows machine nobody uses: .github/workflows/windows-path.yml.
 */

const REPO = path.resolve(import.meta.dirname, '..');
const RootFile = z.object({ publicKey: z.string() });
const FloorFile = z.object({ serial: z.number(), sha256: z.string() });
const PluginList = z.object({
    plugins: z.array(
        z.object({ id: z.string(), version: z.string(), sha256: z.string(), url: z.string() }),
    ),
});
const NOW = Date.parse('2027-01-01T12:00:00Z');

let folder = '';
beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-path-'));
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

function aCheckout(withFloor: boolean): string {
    const checkout = path.join(folder, 'checkout');
    for (const at of [
        'deploy/update-keys',
        'deploy/windows',
        'packages/daemon/src/updates',
        'release',
    ])
        fs.mkdirSync(path.join(checkout, at), { recursive: true });
    fs.writeFileSync(
        path.join(checkout, 'package.json'),
        '{ "name": "mabel", "version": "2.6.0" }',
    );
    fs.copyFileSync(
        path.join(REPO, 'deploy/windows/node.json'),
        path.join(checkout, 'deploy/windows/node.json'),
    );
    if (withFloor)
        fs.writeFileSync(
            path.join(checkout, 'packages/daemon/src/updates/statement-floor.json'),
            '{}',
        );
    return checkout;
}

describe('WINDOWS-30: the throwaway builds', () => {
    it("are signed so that a Mabel built with the run's key takes them, and the released one doesn't", () => {
        const keys = makeThrowawayKeys(NOW);
        const checkout = aCheckout(true);
        stampCheckout(checkout, keys, '999.0.2');
        fs.writeFileSync(
            path.join(checkout, 'release/Mabel-999.0.2-windows.zip'),
            zipEntries([{ name: 'Mabel-999.0.2/app/mabel.mjs', data: Buffer.from('built') }]),
        );
        publishHere(checkout, keys, { version: '999.0.2', releases: path.join(folder, 'out') });
        const read = (name: string) => fs.readFileSync(path.join(folder, 'out/999.0.2', name));
        const file = {
            bytes: read('release-key.json'),
            signature: read('release-key.json.sig'),
        };
        const root = RootFile.parse(
            JSON.parse(
                fs.readFileSync(path.join(checkout, 'deploy/update-keys/root.json'), 'utf8'),
            ),
        );
        const floor = FloorFile.parse(
            JSON.parse(
                fs.readFileSync(
                    path.join(checkout, 'packages/daemon/src/updates/statement-floor.json'),
                    'utf8',
                ),
            ),
        );
        expect(root.publicKey).toBe(publicKeyText(keys.root));
        const statement = checkStatement(file, root.publicKey, floor, NOW);
        expect(statement.releaseKey).toBe(publicKeyText(keys.release));
        const manifest = checkManifest(
            read('update-manifest.json'),
            read('update-manifest.json.sig'),
            publicKeyText(keys.release),
        );
        expect(manifest).toMatchObject({ version: '999.0.2', notes: TEST_NOTES });
        const released = RootFile.parse(
            JSON.parse(fs.readFileSync(path.join(REPO, 'deploy/update-keys/root.json'), 'utf8')),
        );
        expect(() => checkStatement(file, released.publicKey, null, NOW)).toThrow();
    });

    it('leave 2.6.0, which has no statement floor, without one', () => {
        const checkout = aCheckout(false);
        stampCheckout(checkout, makeThrowawayKeys(NOW), '999.0.1');
        expect(
            fs.existsSync(path.join(checkout, 'packages/daemon/src/updates/statement-floor.json')),
        ).toBe(false);
        const described = JSON.parse(fs.readFileSync(path.join(checkout, 'package.json'), 'utf8'));
        expect(described).toEqual({ name: 'mabel', version: '999.0.1' });
    });

    it('list one plugin at an older release, and refuse another zip under its number', async () => {
        const checkout = aCheckout(false);
        const list = path.join(checkout, 'packages/daemon/src/install/known-plugins.json');
        fs.mkdirSync(path.dirname(list), { recursive: true });
        fs.copyFileSync(path.join(REPO, 'packages/daemon/src/install/known-plugins.json'), list);
        const before = PluginList.parse(JSON.parse(fs.readFileSync(list, 'utf8'))).plugins;
        const { id, version, sha256 } = OLDER_PLUGIN;
        const release = (zip: string) => () =>
            Promise.resolve({ id, version, bundle: { url: `${id}-${version}.zip`, sha256: zip } });
        await expect(listOlderPlugin(checkout, release('another'))).rejects.toThrow(
            /not the release/,
        );
        await listOlderPlugin(checkout, release(sha256));
        const after = PluginList.parse(JSON.parse(fs.readFileSync(list, 'utf8'))).plugins;
        expect(after.filter((plugin, at) => plugin.sha256 !== before[at]?.sha256)).toEqual([
            {
                id,
                version,
                sha256,
                url: `https://github.com/mabelguide/mabelguide-${id}/releases/download/v${version}/${id}-${version}.zip`,
            },
        ]);
    });

    it.each(['2.7.0', '999.0', '1999.0.1', '999.0.1-beta'])('are never numbered %s', version => {
        const keys = makeThrowawayKeys(NOW);
        const checkout = aCheckout(true);
        expect(() => stampCheckout(checkout, keys, version)).toThrow(
            /a test build is numbered 999/,
        );
        expect(() => publishHere(checkout, keys, { version, releases: folder })).toThrow(
            /a test build is numbered 999/,
        );
    });
});

describe("WINDOWS-30: what stands in for GitHub on the run's machine", () => {
    const LATEST = '/mabelguide/mabelguide/releases/latest/download/update-manifest.json';

    it("gives Mabel's newest release from its folder, and none before there is one", () => {
        expect(ownReleaseFile(folder, LATEST)).toBe(
            path.join(folder, 'none', 'update-manifest.json'),
        );
        fs.writeFileSync(path.join(folder, 'latest'), '999.0.2\n');
        expect(ownReleaseFile(folder, LATEST)).toBe(
            path.join(folder, '999.0.2', 'update-manifest.json'),
        );
        expect(
            ownReleaseFile(
                folder,
                '/mabelguide/mabelguide/releases/download/v999.0.2/Mabel-999.0.2-windows.zip',
            ),
        ).toBe(path.join(folder, '999.0.2', 'Mabel-999.0.2-windows.zip'));
    });

    it.each([
        '/mabelguide/mabelguide-gamecube/releases/latest/download/manifest.json',
        '/mabelguide/mabelguide/releases/download/v2.6.0/Mabel-2.6.0-windows.zip',
        '/mabelguide/mabelguide/releases/latest/download/../../secret',
    ])('asks the real GitHub for %s', pathname => {
        expect(ownReleaseFile(folder, pathname)).toBeNull();
    });

    it('WINDOWS-35: answers all of the made-up plugin here, its newest and each numbered release', () => {
        const place = `/${MADE_UP_REPO}/releases`;
        const plugin = path.join(folder, MADE_UP_FOLDER);
        fs.mkdirSync(plugin, { recursive: true });
        fs.writeFileSync(path.join(plugin, 'latest'), '1.1.0');
        expect(ownReleaseFile(folder, `${place}/latest/download/manifest.json`)).toBe(
            path.join(plugin, '1.1.0', 'manifest.json'),
        );
        expect(ownReleaseFile(folder, `${place}/download/v1.0.0/made-up-1.0.0.zip`)).toBe(
            path.join(plugin, '1.0.0', 'made-up-1.0.0.zip'),
        );
        for (const other of [`/${MADE_UP_REPO}/`, `${place}/latest/download/../../secret`])
            expect(ownReleaseFile(folder, other)).toBe(path.join(plugin, 'none', 'none'));
    });

    it('counts a request from the moment it comes, before GitHub has answered it', async () => {
        const pathname = '/mabelguide/mabelguide-gamecube/releases/latest/download/manifest.json';
        let log = '{"at":1,"from":"start"}\n';
        let answer = (_status: number) => {};
        const answerOne = answerWith({
            releases: folder,
            note: line => (log += `${JSON.stringify(line)}\n`),
            askGitHub: () => new Promise(resolve => (answer = resolve)),
        });
        expect(requestsIn(log)).toEqual([]);
        const answered = answerOne({ url: pathname }, {});
        expect(requestsIn(log)).toMatchObject([{ from: 'GitHub', pathname }]);
        answer(302);
        await answered;
        expect(log).toContain('"status":302');
        expect(requestsIn(log)).toHaveLength(1);
    });

    it("counts Mabel's own looks for a newer version, not a plugin's nor a file fetched (WINDOWS-36)", () => {
        const at = 1;
        const look = {
            at,
            from: 'here' as const,
            pathname: '/mabelguide/mabelguide/releases/latest/download/update-manifest.json',
        };
        const zip = { ...look, pathname: '/mabelguide/mabelguide/Mabel-999.1.3-windows.zip' };
        const others = [zip, { ...look, from: 'GitHub' as const }];
        expect(looksIn(others)).toBe(0);
        expect(looksIn([look, ...others, look])).toBe(2);
        expect(askedHere(others, 'Mabel-999.1.3-windows.zip')).toBe(1);
    });
});

describe('WINDOWS-31: whether plugins follow', () => {
    const image = (id: string) => ({ id, builds: [{ id, name: id, kind: 'image' }] });
    const saves = { folders: ['~/ROMs'], extensions: ['.iso'] };
    const old = {
        id: 'one',
        version: '0.10.1',
        assets: {},
        games: [{ ...image('first'), inputs: [saves] }],
    };
    const savesKey = fileAskKey({ folder: '~/ROMs', pattern: '*.iso' });
    const plugin = { id: 'one', version: '0.10.1', pinAsks: [], reads: [savesKey], waiting: null };
    const pin = { ...old, version: '0.17.0' };
    const withGame = { ...pin, games: [...old.games, { ...image('second'), inputs: [saves] }] };
    const withFolder = {
        ...pin,
        games: [...old.games, { ...image('second'), inputs: [{ ...saves, folders: ['~/New'] }] }],
    };
    const newKey = fileAskKey({ folder: '~/New', pattern: '*.iso' });
    const gameAsk = { key: 'memory:second:second#second@image:aa', label: 'a new game' };
    const fileAsk = (key: string) => ({ key, label: 'some files' });
    const none = { arrived: [], waits: [], wrong: [] };
    const told = 'one 0.10.1 -> 0.17.0';
    const check = (newer: ManifestPart, now: Partial<PluginNow>) =>
        firstCheck({ before: [old], after: [{ ...plugin, ...now }], pins: [newer] });

    it('takes a folder, a file, a download and a program for a yes, and a game in an emulator for none', () => {
        const adding = (game: Partial<ManifestPart['games'][number]>) =>
            addedConsents(old, { ...pin, games: [...old.games, { id: 'second', ...game }] });
        expect(adding(image('second'))).toEqual([]);
        expect(adding({ inputs: [saves] })).toEqual([]);
        expect(adding({ inputs: [{ ...saves, extensions: ['.gcm'] }] })).toHaveLength(1);
        expect(adding({ inputs: [{ ...saves, folders: ['~/New'] }] })).toEqual([newKey]);
        expect(adding({ downloads: [{ url: 'https://example.com/a', sha256: 'aa' }] })).toEqual([
            'download:https://example.com/a#aa',
        ]);
        expect(adding({ builds: [{ id: 'b', name: 'b.exe', kind: 'program' }] })).toHaveLength(1);
        const turned = [{ id: 'first', builds: [{ id: 'first', name: 'first', kind: 'program' }] }];
        expect(addedConsents(old, { ...pin, games: turned })).toHaveLength(1);
    });

    it("finds the files Mabel's own code finds in every plugin on the list", () => {
        const list = z
            .object({ plugins: z.array(z.object({ manifest: PluginManifestSchema })) })
            .parse(
                JSON.parse(
                    fs.readFileSync(
                        path.join(REPO, 'packages/daemon/src/install/known-plugins.json'),
                        'utf8',
                    ),
                ),
            );
        expect(list.plugins.length).toBeGreaterThan(0);
        for (const { manifest } of list.plugins) {
            const found = [...consentsIn(manifest)].filter(key => key.startsWith('files:'));
            const grants = pluginFileGrants(manifest).map(fileAskKey);
            expect(found.sort(), manifest.id).toEqual(grants.sort());
        }
    });

    it('tells a plugin that came by itself from one that should have', () => {
        expect(check(withGame, { version: '0.17.0' })).toEqual({ ...none, arrived: [told] });
        expect(check(pin, {})).toEqual({ ...none, wrong: [`${told} did not come`] });
        expect(check(withGame, { pinAsks: [gameAsk] })).toEqual({
            ...none,
            wrong: [`${told}: asks for 1 new games`],
        });
        expect(check(pin, { pinAsks: [fileAsk(savesKey)] })).toEqual({
            ...none,
            wrong: [`${told}: asks for 1 files the version in use lists`],
        });
    });

    it('lets one that adds a folder wait, and is wrong when it came or asks for another thing', () => {
        expect(check(withFolder, { pinAsks: [fileAsk(newKey)] })).toEqual({
            ...none,
            waits: [`${told} adds 1, asks for 1: ${newKey}`],
        });
        expect(check(withFolder, { version: '0.17.0' }).wrong).toEqual([
            `${told} came without a yes to ${newKey}`,
        ]);
        expect(check(withFolder, {}).wrong).toEqual([`${told} adds 1, asks for 0`]);
        expect(check(pin, { pinAsks: [fileAsk(newKey)] }).wrong).toEqual([
            `${told} adds nothing, yet asks for 1`,
        ]);
    });

    it('is wrong past the pin, moved or not, or gone, or not on the list', () => {
        expect(check(pin, { version: '0.18.0' }).wrong).toEqual([
            'one went to 0.18.0, past 0.17.0, without its day',
        ]);
        expect(check({ ...pin, version: '0.10.1' }, { version: '0.10.2' }).wrong).toHaveLength(1);
        expect(check({ ...pin, version: '0.10.1' }, {})).toEqual(none);
        expect(firstCheck({ before: [old], after: [], pins: [pin] }).wrong).toHaveLength(1);
        expect(firstCheck({ before: [old], after: [plugin], pins: [] }).wrong).toHaveLength(1);
    });

    it('once every yes is given, names each plugin older than the list, and none past it', () => {
        const pins = [pin, { id: 'two', version: '0.9.0' }];
        expect(
            behindTheList(
                [
                    { id: 'one', version: '0.10.1' },
                    { id: 'two', version: '0.9.0' },
                ],
                pins,
            ),
        ).toEqual([told]);
        expect(behindTheList([{ id: 'one', version: '0.18.0' }], pins)).toEqual([]);
    });

    describe('a day on, by what GitHub named at that check', () => {
        const waits = (version: string, automatic = true) => ({ version, automatic });
        type OnADay = Pick<PluginNow, 'id' | 'version' | 'waiting'>;
        const before: OnADay = { id: 'one', version: '0.17.0', waiting: waits('0.18.0') };
        const day = (after: Partial<OnADay>, newest?: string) =>
            aDayOn({
                before: [before],
                after: [{ ...before, ...after }],
                named: newest === undefined ? {} : { one: newest },
            });
        const nothing = { came: [], startedAgain: [], wrong: [] };

        it('expects what waited, still the newest, to have come', () => {
            expect(day({ version: '0.18.0', waiting: null }, '0.18.0')).toEqual({
                ...nothing,
                came: ['one 0.17.0 -> 0.18.0'],
            });
            expect(day({}, '0.18.0').wrong).toHaveLength(1);
            expect(day({}).wrong).toHaveLength(1);
        });

        it('lets a release published meanwhile start a day of its own, and no sooner install', () => {
            expect(day({ waiting: waits('0.19.0') }, '0.19.0')).toEqual({
                ...nothing,
                startedAgain: ['one 0.18.0 was due, GitHub named 0.19.0, 0.19.0 waits'],
            });
            expect(day({ version: '0.19.0', waiting: null }, '0.19.0').wrong).toHaveLength(1);
            expect(day({ waiting: null }, '0.19.0').wrong).toHaveLength(1);
        });

        it('is wrong of a newer release that was missed, or never asked about', () => {
            const idle = { id: 'one', version: '0.18.0', waiting: null };
            const seen = (named: Record<string, string>, over = {}) =>
                aDayOn({ before: [{ ...idle, ...over }], after: [idle], named });
            expect(seen({ one: '0.18.0' })).toEqual(nothing);
            expect(seen({ one: '0.19.0' }).wrong).toEqual([
                'one 0.18.0: GitHub named 0.19.0, yet nothing waits',
            ]);
            expect(seen({}).wrong).toEqual(["one: GitHub wasn't asked for its newest"]);
            expect(seen({}, { withMabel: true })).toEqual(nothing);
            const asks = { ...idle, waiting: waits('0.19.0', false) };
            const missed = aDayOn({ before: [asks], after: [asks], named: { one: '0.20.0' } });
            expect(missed.wrong).toHaveLength(1);
        });

        it('lets a release the list takes back go unseen, and no other', () => {
            const idle = { id: 'one', version: '0.18.0', waiting: null };
            const named = { one: '0.19.0' };
            const day = (versions: string[]) =>
                aDayOn({ before: [idle], after: [idle], named, withdrawn: { one: versions } });
            expect(day(['0.19.0'])).toEqual(nothing);
            expect(day(['0.17.0']).wrong).toHaveLength(1);
            const due = { ...idle, waiting: waits('0.19.0', true) };
            const withdrawn = { one: ['0.19.0'] };
            expect(aDayOn({ before: [due], after: [idle], named, withdrawn })).toEqual(nothing);
            const taken = [{ ...idle, version: '0.19.0' }];
            expect(aDayOn({ before: [due], after: taken, named, withdrawn }).wrong).toHaveLength(1);
        });

        it('says where to look when the list takes a zip of that plugin back by its hash alone', () => {
            const idle = { id: 'one', version: '0.18.0', waiting: null };
            const seen = (byHash: string[]) =>
                aDayOn({ before: [idle], after: [idle], named: { one: '0.19.0' }, byHash }).wrong;
            expect(seen(['two'])).toHaveLength(1);
            const [missed = '', hint] = seen(['one']);
            expect(hint).toContain('by its hash alone');
            expect(hint).toContain(missed);
        });

        it('expects nothing of one that waits for a yes, and no move that was not due', () => {
            const asks = { ...before, waiting: waits('0.18.0', false) };
            const named = { one: '0.18.0' };
            expect(aDayOn({ before: [asks], after: [asks], named })).toEqual(nothing);
            const moved = { ...asks, version: '0.18.0', waiting: null };
            expect(aDayOn({ before: [asks], after: [moved], named }).wrong).toHaveLength(1);
            expect(aDayOn({ before: [asks], after: [], named }).wrong).toEqual(['one is gone']);
        });

        it('reads the newest from the redirect GitHub sent Mabel to, the last one asked for', () => {
            const of = (rest: string) => ({
                pathname: `/mabelguide/mabelguide-one/releases/${rest}`,
            });
            const requests = [
                of('latest/download/manifest.json'),
                of('download/v0.18.0/manifest.json'),
                of('download/v0.19.0/manifest.json'),
                of('download/v0.20.0/one-0.20.0.zip'),
                { pathname: '/mabelguide/another/releases/download/v9.0.0/manifest.json' },
            ];
            expect(
                namedNewest(requests, [{ id: 'one', repo: 'mabelguide/mabelguide-one' }]),
            ).toEqual({
                one: '0.19.0',
            });
        });
    });

    it('is wrong of a plugin that updated itself and says it gets no updates', () => {
        const moved = { name: 'One', from: '0.17.0', to: '0.18.0' };
        expect(saysNoUpdates(moved, 'One | Up to date | Version | 0.18.0')).toEqual([]);
        const denied = 'One | No updates: added from a zip | Version | 0.18.0';
        expect(saysNoUpdates(moved, denied)).toHaveLength(1);
        expect(saysNoUpdates(moved, 'One | Up to date | Version | 0.17.0')).toHaveLength(1);
        expect(saysNoUpdates({ ...moved, to: '0.17.0' }, denied)).toEqual([]);
    });

    it('knows an ask for a file by the key Mabel gives it', () => {
        const grants: FileGrant[] = [
            { folder: '~/ROMs', pattern: '*.iso' },
            { folder: '~/Games/*', pattern: 'a/*.wad', folderNames: 'wide' },
        ];
        const keys = fileGrantPermissions(grants).map(({ key }) => key);
        expect(grants.map(fileAskKey)).toEqual(keys);
        expect(fileKeysOf([gameAsk, ...fileGrantPermissions(grants)])).toEqual(keys);
    });

    it('moves back only the times that are saved', () => {
        const saved = {
            installed: {
                chosen: null,
                plugins: {
                    one: { version: '1.0.0', pending: { firstSeenAt: 1000, waitedOut: false } },
                    two: { version: '1.0.0', pending: null },
                    pinned: { version: '1.0.0', pending: { firstSeenAt: 0, waitedOut: true } },
                },
            },
            checks: { lastCheckAt: 1000, lastSuccessAt: null, lastFailure: null },
        };
        expect(asIfOff(saved, 400)).toEqual({
            installed: {
                chosen: null,
                plugins: {
                    ...saved.installed.plugins,
                    one: { version: '1.0.0', pending: { firstSeenAt: 600, waitedOut: false } },
                },
            },
            checks: { lastCheckAt: 600, lastSuccessAt: null, lastFailure: null },
        });
    });
});

const WORKFLOW = fs.readFileSync(path.join(REPO, '.github/workflows/windows-path.yml'), 'utf8');

describe('WINDOWS-30: the job', () => {
    it("runs on 2.6.0's source and today's, and keeps nothing of a build but pictures", () => {
        expect(WORKFLOW).toMatch(/ref: [0-9a-f]{40} # v2\.6\.0$/m);
        expect(WORKFLOW).toMatch(/node tools\/windows-path-next\.mjs \S+ mabel-before/);
        const uploaded = [...WORKFLOW.matchAll(/^ {10}path: (.*)$/gm)]
            .map(([, files]) => files)
            .filter(files => files !== 'mabel-before');
        expect(uploaded).toHaveLength(4);
        for (const files of uploaded) expect(files).toMatch(/\/windows-path\/\*\.png$/);
        expect(WORKFLOW).not.toMatch(/gh release|actions\/cache/);
        for (const place of [
            'updates/**',
            'install/**',
            'config/updates-start.ts',
            'cli/apply-update.ts',
        ])
            expect(WORKFLOW).toContain(`- 'packages/daemon/src/${place}'`);
        /* a later line wins, so the pins are left out after the folder is taken in */
        const places = [...WORKFLOW.matchAll(/^ {6}- '(.*)'$/gm)].map(([, place]) => place);
        const pins = places.indexOf('!packages/daemon/src/install/known-plugins.json');
        expect(pins).toBeGreaterThan(places.indexOf('packages/daemon/src/install/**'));
    });
});

describe('WINDOWS-32: the job', () => {
    it("runs Setup's choices, on a machine GitHub throws away", () => {
        expect(WORKFLOW).toContain('node tools/windows-path-choices.mjs');
        const script = fs.readFileSync(path.join(REPO, 'tools/windows-path-choices.mjs'), 'utf8');
        expect(script).toContain('steps.onlyOnAnEmptyMachine()');
    });
});

describe('WINDOWS-33: the job', () => {
    it("presses Setup's pages as an account of its own, in Users alone", () => {
        expect(WORKFLOW).toContain('node tools/windows-path-pages.mjs');
        const script = fs.readFileSync(path.join(REPO, 'tools/windows-path-pages.mjs'), 'utf8');
        expect(script).toContain('steps.onlyOnAnEmptyMachine()');
        const account = fs.readFileSync(path.join(REPO, 'tools/windows-path-player.mjs'), 'utf8');
        expect(account.match(/Add-LocalGroupMember.*/g)).toEqual([
            "Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $env:WINPATH_PLAYER",
        ]);
    });
});
