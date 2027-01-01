import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Os, PcGameAccess } from '@mabelguide/sources';
import { pluginFileGrants } from '@mabelguide/sdk';
import { FileGrants } from '../plugins/file-grants.js';
import {
    firstStartRig,
    pinFor,
    savedState,
    wantedFile,
    writeChoice,
} from '../testing/first-start-rig.js';
import { installLatest, root, setup, versionOn } from '../testing/install-harness.js';
import { makeRelease, type ReleaseOptions } from '../testing/plugin-release.js';
import { FirstStartInstall } from './first-start.js';
import { heldWithMabel } from './held-with-mabel.js';
import { PluginInstaller } from './installer.js';

/*
 * What an update asks of the files (FILES-48): only a line the installed version's manifest didn't
 * pair, never one it already listed; and an update that installs itself allows nothing. Each for a
 * check by the plugin's link and for this Mabel's own pin.
 */

const GAMES = '~/Games/Demo';
const MORE = '~/Games/More';
const grantsOf = () => new FileGrants(path.join(root, 'config'), () => {});
const recordFile = () => path.join(root, 'config', 'plugin-files.json');
const cardOf = (installer: PluginInstaller) =>
    installer.info('demo', path.join(root, 'plugins/demo'));
const labels = (wants: ReadonlyArray<{ label: string }> | undefined) => wants?.map(w => w.label);
const savedWants = () => savedState().plugins.demo?.pending?.wants.map(w => w.label);

/* the lines allowed for the installed version: only those given, none when empty */
function allowOnly(folders: string[]) {
    const grants = grantsOf();
    grants.forget('demo');
    if (folders.length === 0) return grants;
    const manifest = makeRelease({ folders }).manifest;
    grants.accept(manifest, pluginFileGrants(manifest));
    return grants;
}

describe('FILES-48: a plugin found at its link', () => {
    it('FILES-48: an update with the same lines installs by itself and allows nothing', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: [GAMES] });
        const grants = allowOnly([]);
        s.latest({ version: '1.1.0', folders: [GAMES] });
        await installer.checkForUpdates();
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.1.0');
        expect(grants.getUnaccepted(makeRelease({ folders: [GAMES] }).manifest)).toHaveLength(1);
        expect(JSON.parse(fs.readFileSync(recordFile(), 'utf8'))).toEqual({ accepted: {} });
    });

    it('FILES-48: an update adding a line asks for that line alone, and "Allow and update" shows and accepts every line not yet allowed', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: [GAMES] });
        const grants = allowOnly([]);
        s.latest({ version: '1.1.0', folders: [GAMES, MORE] });
        await installer.checkForUpdates();
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(savedWants()).toEqual(['Read every file in ~/Games/More to build maps']);
        const update = cardOf(installer)?.update;
        expect(labels(update?.wants)).toEqual(['Read every file in ~/Games/More to build maps']);
        expect(update?.automatic).toBe(false);
        /* a yes covers only the lines shown: the others not yet allowed are shown first */
        await expect(installer.update('demo', update?.sha256 ?? '')).rejects.toThrow(
            /changed since you looked/,
        );
        expect(versionOn()).toBe('1.0.0');
        expect(labels(cardOf(installer)?.update?.wants)).toEqual([
            'Read every file in ~/Games/More to build maps',
            'Read every file in ~/Games/Demo to build maps',
        ]);
        await installer.update('demo', update?.sha256 ?? '');
        expect(versionOn()).toBe('1.1.0');
        expect(grants.getUnaccepted(makeRelease({ folders: [GAMES, MORE] }).manifest)).toEqual([]);
    });

    it('FILES-48: a line refused or forgotten stays unallowed after an update that installs itself', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: [GAMES, MORE] });
        const grants = allowOnly([GAMES]);
        s.latest({ version: '1.1.0', folders: [GAMES, MORE] });
        await installer.checkForUpdates();
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.1.0');
        const left = grants.getUnaccepted(makeRelease({ folders: [GAMES, MORE] }).manifest);
        expect(left.map(g => g.folder)).toEqual([MORE]);
    });
});

/* this Mabel's pin is kept on a Windows PC (PLUGINS-102); the plugin was chosen in Setup */
const WINDOWS: Pick<Os, 'games'> = { games: {} as PcGameAccess };

async function chosenInSetup(folders: string[]) {
    const pin = pinFor('demo', { folders });
    const rig = firstStartRig([pin]);
    writeChoice(['demo']);
    await new FirstStartInstall(rig.make(), wantedFile()).start();
    expect(versionOn()).toBe('1.0.0');
    const reopen = (o: ReleaseOptions) => {
        const next = pinFor('demo', { version: '1.2.0', ...o });
        rig.s.routes.set(next.entry.url, next.release.zip);
        return new PluginInstaller({
            ...rig.s.options(),
            known: [next.entry],
            heldWithMabel: heldWithMabel(WINDOWS, [{ pluginId: 'demo' }]),
        });
    };
    return { reopen };
}

describe("FILES-48: a plugin at this Mabel's pin", () => {
    it('FILES-48: a newer pin with the same lines installs by itself and allows nothing', async () => {
        const { reopen } = await chosenInSetup([GAMES]);
        await reopen({ folders: [GAMES] }).applyWaitingUpdates();
        expect(versionOn()).toBe('1.2.0');
        expect(grantsOf().getUnaccepted(makeRelease({ folders: [GAMES] }).manifest)).toHaveLength(
            1,
        );
    });

    it('FILES-48: a newer pin adding a line asks for that line alone', async () => {
        const { reopen } = await chosenInSetup([GAMES]);
        const installer = reopen({ folders: [GAMES, MORE] });
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(savedWants()).toEqual(['Read every file in ~/Games/More to build maps']);
        expect(cardOf(installer)?.update?.automatic).toBe(false);
    });

    it('FILES-48: a line refused or forgotten stays unallowed after a pin that installs itself', async () => {
        const { reopen } = await chosenInSetup([GAMES, MORE]);
        allowOnly([GAMES]);
        await reopen({ folders: [GAMES, MORE] }).applyWaitingUpdates();
        expect(versionOn()).toBe('1.2.0');
        const manifest = makeRelease({ folders: [GAMES, MORE] }).manifest;
        expect(
            grantsOf()
                .getUnaccepted(manifest)
                .map(g => g.folder),
        ).toEqual([MORE]);
    });
});
