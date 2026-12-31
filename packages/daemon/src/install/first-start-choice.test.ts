import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pluginPermissions } from '@mabelguide/sdk';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
import { FileGrants } from '../plugins/file-grants.js';
import { root, versionOn } from '../testing/install-harness.js';
import {
    firstStartRig,
    pinFor,
    savedState,
    wantedFile,
    writeChoice,
} from '../testing/first-start-rig.js';
import { FirstStartInstall } from './first-start.js';
import { STATE_FILE } from './install-state.js';

/*
 * What the daemon makes of the installer's choice file (PLUGINS-61 to 63, 67). The loop, its
 * retries and "Try again" are first-start.test.ts.
 */

const demo = () => pinFor('demo');

describe('PLUGINS-61: reading plugins-wanted.json', () => {
    it('PLUGINS-08, PLUGINS-61: a missing file wants nothing: no request, nothing installed, never "all"', async () => {
        const { s, requests, make } = firstStartRig([demo(), pinFor('other')]);
        const installer = make();
        await new FirstStartInstall(installer, wantedFile()).start();
        expect(requests).toEqual([]);
        expect(installer.wanted()).toEqual({});
        expect(installer.choiceProblem).toBeNull();
        expect(s.installed()).toEqual([]);
        expect(installer.knownList().map(k => k.id)).toEqual(['demo', 'other']);
    });

    it('PLUGINS-72: an install that has plugins and no choice file (made before the file existed) keeps them: nothing fetched, removed or hidden, the record untouched', async () => {
        const pin = demo();
        const { s, requests, make } = firstStartRig([pin, pinFor('other')]);
        /* the player's earlier install of demo, and their own hiding of another plugin */
        await make().installKnown('demo', pin.entry.sha256);
        const before = fs.readFileSync(path.join(root, STATE_FILE), 'utf8');
        const seen = requests.length;
        expect(fs.existsSync(wantedFile())).toBe(false);
        const installer = make();
        await new FirstStartInstall(installer, wantedFile()).start();
        expect(requests.length).toBe(seen);
        expect(installer.wanted()).toEqual({});
        expect(installer.choiceProblem).toBeNull();
        expect(s.installed()).toHaveLength(1);
        expect(versionOn('demo')).toBe(pin.entry.version);
        expect(fs.readFileSync(path.join(root, STATE_FILE), 'utf8')).toBe(before);
        expect(savedState().chosen).toBeNull();
    });

    const BAD: Array<[string, string]> = [
        ['not JSON', '{"installId": "one", "ids": ["demo"'],
        ['a wrong shape', JSON.stringify({ ids: ['demo'] })],
        ['"all" in a word', JSON.stringify({ installId: 'one', ids: 'all' })],
        ['an id that is not a plugin id', JSON.stringify({ installId: 'one', ids: ['No Such!'] })],
        ['an id twice', JSON.stringify({ installId: 'one', ids: ['demo', 'demo'] })],
        [
            'more ids than the index holds',
            JSON.stringify({ installId: 'one', ids: ['demo', 'a', 'b'] }),
        ],
        ['an install id that is not plain', JSON.stringify({ installId: '../x', ids: [] })],
    ];
    it.each(BAD)(
        'PLUGINS-61: %s installs nothing, stays where it is and says why',
        async (_name, text) => {
            const { requests, make } = firstStartRig([demo(), pinFor('other')]);
            fs.writeFileSync(wantedFile(), text);
            const installer = make();
            await new FirstStartInstall(installer, wantedFile()).start();
            expect(requests).toEqual([]);
            expect(installer.wanted()).toEqual({});
            expect(installer.choiceProblem).toMatch(/\S/);
            expect(fs.readFileSync(wantedFile(), 'utf8')).toBe(text);
            expect(installer.knownList()).toHaveLength(2);
        },
    );

    it('PLUGINS-61: an id of the right shape that the index does not hold is left out, and the rest installs', async () => {
        const { requests, make } = firstStartRig([demo(), pinFor('other')]);
        writeChoice(['demo', 'nosuch']);
        const installer = make();
        await installer.adoptChoice(wantedFile());
        expect(Object.keys(installer.wanted())).toEqual(['demo']);
        expect(requests).toEqual([]);
    });

    it('PLUGINS-61: an unreadable file is said, then a good one at the next start clears it', async () => {
        const { make } = firstStartRig([demo()]);
        fs.writeFileSync(wantedFile(), 'nope');
        const first = make();
        await first.adoptChoice(wantedFile());
        expect(first.choiceProblem).toMatch(/JSON/);
        writeChoice(['demo']);
        const second = make();
        await second.adoptChoice(wantedFile());
        expect(second.choiceProblem).toBeNull();
        expect(Object.keys(second.wanted())).toEqual(['demo']);
    });
});

describe('PLUGINS-62: the record of the choice', () => {
    it('PLUGINS-62: writes chosen and wanted, with the permissions the index shows', async () => {
        const pin = demo();
        const { make } = firstStartRig([pin]);
        writeChoice(['demo']);
        await make().adoptChoice(wantedFile());
        const saved = savedState();
        expect(saved.chosen).toEqual({ installId: 'one', ids: ['demo'] });
        expect(saved.wanted).toEqual({
            demo: {
                permissions: pluginPermissions(pin.entry.manifest, PERMISSION_CONTEXT),
                reason: null,
                failedSha256: null,
            },
        });
        expect(saved.wanted.demo?.permissions.length).toBeGreaterThan(0);
    });

    it('PLUGINS-08, PLUGINS-62: a choice of none is recorded as none, and wants nothing', async () => {
        const { requests, make } = firstStartRig([demo()]);
        writeChoice([], 'none-chosen');
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(savedState().chosen).toEqual({ installId: 'none-chosen', ids: [] });
        expect(savedState().wanted).toEqual({});
        expect(requests).toEqual([]);
    });

    it('PLUGINS-62: the file is read again only for a new installId; losing it changes nothing', async () => {
        const { make, requests } = firstStartRig([demo(), pinFor('other')]);
        writeChoice(['demo']);
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(versionOn()).toBe('1.0.0');
        /* the same installId with other ids is not read again */
        writeChoice(['demo', 'other']);
        const again = make();
        await again.adoptChoice(wantedFile());
        expect(again.wanted()).toEqual({});
        expect(savedState().chosen?.ids).toEqual(['demo']);
        /* the file is gone: the record stands, and nothing is wanted or fetched */
        fs.rmSync(wantedFile());
        const restarted = make();
        await new FirstStartInstall(restarted, wantedFile()).start();
        expect(savedState().chosen).toEqual({ installId: 'one', ids: ['demo'] });
        expect(requests).toHaveLength(1);
        /* a reinstall's new installId is a new choice */
        writeChoice(['other'], 'two');
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(savedState().chosen).toEqual({ installId: 'two', ids: ['other'] });
        expect(requests).toHaveLength(2);
    });

    it('PLUGINS-62: a damaged installed.json is refused whole: the start goes on, and nothing is fetched', async () => {
        const { requests, make } = firstStartRig([demo()]);
        fs.writeFileSync(path.join(root, STATE_FILE), '{ not json');
        writeChoice(['demo']);
        const installer = make();
        await expect(
            new FirstStartInstall(installer, wantedFile()).start(),
        ).resolves.toBeUndefined();
        expect(requests).toEqual([]);
        expect(installer.damaged).toMatch(/./);
    });
});

describe('PLUGINS-63: a first-start install records no file line', () => {
    it('PLUGINS-03, PLUGINS-63: the plugin installs as an index install, and its files are still asked about', async () => {
        const pin = pinFor('demo', { folders: ['~/Games/Demo'] });
        const { s, make } = firstStartRig([pin]);
        const grants = new FileGrants(path.join(root, 'config'), () => {});
        /* an earlier yes under this id (a plugin removed outside Mabel): not carried over */
        grants.acceptAll(pin.entry.manifest);
        expect(grants.getUnaccepted(pin.entry.manifest)).toEqual([]);
        writeChoice(['demo']);
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(versionOn()).toBe('1.0.0');
        expect(savedState().plugins.demo).toMatchObject({
            kind: 'index',
            autoUpdate: false,
            url: pin.entry.url,
        });
        expect(grants.getUnaccepted(pin.entry.manifest)).toHaveLength(1);
        expect(s.installed()).toHaveLength(1);
    });

    it('PLUGINS-63: installing the same plugin from Known plugins still records the yes it shows', async () => {
        const pin = pinFor('demo', { folders: ['~/Games/Demo'] });
        const { make } = firstStartRig([pin]);
        const grants = new FileGrants(path.join(root, 'config'), () => {});
        await make().installKnown('demo', pin.entry.sha256);
        expect(grants.getUnaccepted(pin.entry.manifest)).toEqual([]);
    });
});

describe('PLUGINS-67: only what the player chose, and never put back', () => {
    it('PLUGINS-67: a plugin left out of the choice is never fetched', async () => {
        const { requests, make } = firstStartRig([demo(), pinFor('other')]);
        writeChoice(['other']);
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(requests.map(r => path.basename(r))).toEqual(['other-1.0.0.zip']);
    });

    it('PLUGINS-08, PLUGINS-67: a plugin removed, or installed by hand, is not put back by a later start', async () => {
        const pin = demo();
        const { requests, make } = firstStartRig([pin, pinFor('other')]);
        writeChoice(['demo', 'other']);
        const installer = make();
        const first = new FirstStartInstall(installer, wantedFile());
        await first.start();
        await installer.remove('demo');
        expect(requests).toHaveLength(2);
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(requests).toHaveLength(2);
        expect(savedState().wanted).toEqual({});
        expect(savedState().plugins.demo).toBeUndefined();
    });

    it('PLUGINS-67: a wanted plugin the player installs by hand leaves wanted, with one request', async () => {
        const pin = demo();
        const { requests, make } = firstStartRig([pin]);
        writeChoice(['demo']);
        const installer = make();
        await installer.adoptChoice(wantedFile());
        await installer.installKnown('demo', pin.entry.sha256);
        expect(installer.wanted()).toEqual({});
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(requests).toHaveLength(1);
    });

    it('PLUGINS-67: a wanted plugin whose pin asks for more than was kept waits for the player, with no request', async () => {
        /* a build that asks on every OS: a program named .exe is asked about on Windows only */
        const pin = pinFor('demo', { builds: [{ id: 'aaaa', name: 'game', kind: 'program' }] });
        const { requests, make } = firstStartRig([pin]);
        writeChoice(['demo']);
        await make().adoptChoice(wantedFile());
        /* an older core kept what the pin asked then: nothing */
        const file = path.join(root, STATE_FILE);
        const state = JSON.parse(fs.readFileSync(file, 'utf8'));
        state.wanted.demo.permissions = [];
        fs.writeFileSync(file, JSON.stringify(state));
        const installer = make();
        const outcome = await installer.installWanted('demo');
        expect(outcome).toEqual({ kind: 'waits', reason: 'it asks for more than you were shown' });
        expect(requests).toEqual([]);
        expect(savedState().wanted.demo?.reason).toBe('it asks for more than you were shown');
        expect(installer.knownList().map(k => k.id)).toEqual(['demo']);
    });
});

describe('LINUXINSTALL-40: why a put-back restores what the daemon recorded as well as the file', () => {
    /* the daemon's side of a failed run: it read the new file into installed.json and then did
     * not answer. These pin what the old file does to that record, so the installer puts the
     * record back with the file (tests/linux-install.test.ts holds that it does). */
    it('LINUXINSTALL-40: the old file under another installId is read again as a new choice', async () => {
        const { make } = firstStartRig([demo(), pinFor('other')]);
        writeChoice([], 'new-run');
        await make().adoptChoice(wantedFile());
        expect(savedState().chosen).toEqual({ installId: 'new-run', ids: [] });
        writeChoice(['demo'], 'old-run');
        await make().adoptChoice(wantedFile());
        expect(savedState().chosen).toEqual({ installId: 'old-run', ids: ['demo'] });
        expect(Object.keys(savedState().wanted)).toEqual(['demo']);
    });

    it('LINUXINSTALL-40: an old default "all" is ignored once a choice is recorded, so the failed run stays', async () => {
        const { make } = firstStartRig([demo(), pinFor('other')]);
        writeChoice([], 'new-run');
        await make().adoptChoice(wantedFile());
        fs.writeFileSync(
            wantedFile(),
            JSON.stringify({ installId: 'old-run', ids: ['demo', 'other'], byDefault: true }),
        );
        await make().adoptChoice(wantedFile());
        expect(savedState().chosen?.installId).toBe('new-run');
        expect(savedState().wanted).toEqual({});
    });
});
