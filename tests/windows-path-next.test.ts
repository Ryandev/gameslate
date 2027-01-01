import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { fileGrantPermissions, type FileGrant } from '@mabelguide/sdk';
import { checkManifest, checkStatement } from '../packages/daemon/src/updates/signed-files.js';
import { zipEntries } from '../tools/package-windows-tester.mjs';
import { asIfOff, dueAfterADay, fileAskKey, firstCheck } from '../tools/windows-path-follow.mjs';
import { ownReleaseFile } from '../tools/windows-path-github.mjs';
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
});

describe('WINDOWS-31: whether plugins follow', () => {
    const plugin = {
        id: 'one',
        version: '0.10.1',
        pinAsks: [],
        reads: ['files:old'],
        waiting: null,
    };
    const before = [{ id: 'one', version: '0.10.1' }];
    const pins = { one: '0.17.0' };
    const none = { arrived: [], stayed: [], wrong: [], newAsks: [], oldFiles: [], newerWaits: [] };

    it('tells a plugin at the new pin from one that stayed', () => {
        const arrived = firstCheck({ before, after: [{ ...plugin, version: '0.17.0' }], pins });
        expect(arrived).toEqual({ ...none, arrived: ['one 0.10.1 -> 0.17.0, is 0.17.0'] });
        expect(firstCheck({ before, after: [plugin], pins })).toEqual({
            ...none,
            stayed: ['one 0.10.1 -> 0.17.0, is 0.10.1'],
        });
    });

    it('is wrong past the pin, or gone, or not on the list', () => {
        const past = firstCheck({ before, after: [{ ...plugin, version: '0.18.0' }], pins });
        expect(past.wrong).toEqual(['one went to 0.18.0, past 0.17.0, without its day']);
        expect(firstCheck({ before, after: [], pins }).wrong).toHaveLength(1);
        expect(firstCheck({ before, after: [plugin], pins: {} }).wrong).toHaveLength(1);
    });

    it('is wrong for a plugin past a pin that did not move', () => {
        const moved = { ...plugin, version: '0.10.2' };
        expect(firstCheck({ before, after: [moved], pins: { one: '0.10.1' } }).wrong).toHaveLength(
            1,
        );
        expect(firstCheck({ before, after: [plugin], pins: { one: '0.10.1' } })).toEqual(none);
    });

    it("counts a zip newer than the pin that waits, and a pin that waits for the player's yes", () => {
        const waiting = { version: '0.18.0', automatic: true };
        const after = [{ ...plugin, version: '0.17.0', waiting }];
        expect(firstCheck({ before, after, pins }).newerWaits).toEqual(['one 0.18.0']);
        const saves = { key: 'files:old', label: 'the saves' };
        const asking = (pinAsks: { key: string; label: string }[]) =>
            firstCheck({ before, after: [{ ...plugin, pinAsks }], pins });
        expect(asking([saves, { key: 'game:new', label: 'a new game' }])).toEqual({
            ...none,
            newAsks: [
                'one 0.10.1 -> 0.17.0, is 0.10.1: asks a new game; and 1 files the version in use lists too',
            ],
        });
        expect(asking([saves])).toEqual({
            ...none,
            oldFiles: [
                'one 0.10.1 -> 0.17.0, is 0.10.1: asks only for 1 files the version in use lists too',
            ],
        });
        expect(
            dueAfterADay([
                ...after,
                { id: 'two', waiting: { version: '1.0.0', automatic: false } },
            ]),
        ).toEqual([{ id: 'one', version: '0.18.0' }]);
    });

    it('knows an ask for a file by the key Mabel gives it', () => {
        const grants: FileGrant[] = [
            { folder: '~/ROMs', pattern: '*.iso' },
            { folder: '~/Games/*', pattern: 'a/*.wad', folderNames: 'wide' },
        ];
        expect(grants.map(fileAskKey)).toEqual(fileGrantPermissions(grants).map(({ key }) => key));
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
        expect(WORKFLOW).toContain('ref: v2.6.0');
        expect(WORKFLOW).toMatch(/node tools\/windows-path-next\.mjs \S+ mabel-before/);
        const uploaded = [...WORKFLOW.matchAll(/^ {10}path: (.*)$/gm)]
            .map(([, files]) => files)
            .filter(files => files !== 'mabel-before');
        expect(uploaded).toHaveLength(4);
        for (const files of uploaded) expect(files).toMatch(/\/windows-path\/\*\.png$/);
        expect(WORKFLOW).not.toMatch(/gh release|actions\/cache/);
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
