import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GameBuild, PluginManifest } from '@mabelguide/sdk';
import { pluginPermissions } from '@mabelguide/sdk';
import { addedHere } from '../config/permissions-here.js';
import { installLatest, root, setup, versionOn } from '../testing/install-harness.js';
import { makeRelease } from '../testing/plugin-release.js';
import type { PluginInstaller } from './installer.js';

/*
 * What an update asks for (SETTINGS-905): a game read inside an emulator is no permission of its own,
 * so an update that adds only one installs by itself; a program, a download and a file line still wait.
 */

const PROGRAM: GameBuild = { id: 'aaaa', name: 'game', kind: 'program' };
const IMAGE: GameBuild = { id: 'CZLE.2', name: 'ZELDA', kind: 'image', sha1: 'c'.repeat(40) };
const OTHER_IMAGE: GameBuild = { id: 'NSME.0', name: 'MARIO', kind: 'image', sha1: 'd'.repeat(40) };
const MORE = '~/Games/More';

const cardOf = (installer: PluginInstaller) =>
    installer.info('demo', path.join(root, 'plugins/demo'))?.update;

async function updateFrom(installed: GameBuild[], next: GameBuild[], folders?: string[]) {
    const s = setup();
    const installer = await installLatest(s, { builds: installed });
    s.latest({ version: '1.1.0', builds: next, ...(folders ? { folders } : {}) });
    await installer.checkForUpdates();
    await installer.applyWaitingUpdates();
    return installer;
}

describe('SETTINGS-905: an update waits only for a folder or file line, a download or a program', () => {
    it('SETTINGS-905: an update adding a game image alone installs by itself', async () => {
        await updateFrom([PROGRAM], [PROGRAM, IMAGE]);
        expect(versionOn()).toBe('1.1.0');
    });

    it('SETTINGS-905: another image in the same plugin (a second emulator game) installs by itself too', async () => {
        await updateFrom([IMAGE], [IMAGE, OTHER_IMAGE]);
        expect(versionOn()).toBe('1.1.0');
    });

    it('SETTINGS-905: an update adding an image and a file line waits, and lists the line alone', async () => {
        const installer = await updateFrom([PROGRAM], [PROGRAM, IMAGE], [MORE]);
        expect(versionOn()).toBe('1.0.0');
        expect(cardOf(installer)?.wants.map(w => w.label)).toEqual([
            `Read every file in ${MORE} to build maps`,
        ]);
    });

    it('SETTINGS-905: an update adding a program (a PC game) waits', async () => {
        const second: GameBuild = { id: 'bbbb', name: 'other', kind: 'program' };
        const installer = await updateFrom([PROGRAM], [PROGRAM, second]);
        expect(versionOn()).toBe('1.0.0');
        expect(cardOf(installer)?.wants.map(w => w.key)).toEqual([
            expect.stringContaining('memory:demo-game:bbbb'),
        ]);
    });

    it('SETTINGS-905: an image turned into a program waits', async () => {
        const turned: GameBuild = { id: IMAGE.id, name: IMAGE.name, kind: 'program' };
        await updateFrom([IMAGE], [turned]);
        expect(versionOn()).toBe('1.0.0');
    });

    it('SETTINGS-905: the manifest still lists the image, so "May read" shows it', () => {
        const manifest: PluginManifest = makeRelease({ builds: [PROGRAM, IMAGE] }).manifest;
        const keys = pluginPermissions(manifest).map(p => p.key);
        expect(keys).toHaveLength(2);
        expect(keys.some(key => key.includes('CZLE.2'))).toBe(true);
        expect(addedHere([], manifest).map(p => p.key)).toEqual([
            expect.stringContaining('memory:demo-game:aaaa'),
        ]);
    });
});
