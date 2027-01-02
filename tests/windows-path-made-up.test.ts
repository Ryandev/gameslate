import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PluginManifestSchema } from '@mabelguide/sdk';
import { inspectPlugin, loadQuickJs } from '@mabelguide/sdk/host';
import { findPsxRam, PsxMemory, psxPlatform, readPsxDisc } from '@mabelguide/sources/consoles/psx';
import {
    fakePsxEmulator,
    sliceReaderOf,
} from '../packages/sources/src/platforms/psx/testing/psx-fakes.js';
import { readZip } from '../packages/daemon/src/install/zip.js';
import {
    MADE_UP,
    madeUpParts,
    makeDisc,
    makePlugin,
    placeDisc,
    publishPlugin,
    startEmulator,
    type MadeUpDisc,
    type MadeUpParts,
} from '../tools/windows-path-made-up.mjs';

/*
 * The game made for the Windows run (docs/specs/windows.md, WINDOWS-35) is one Mabel's own code reads:
 * its disc, its plugin in the sandbox, and the memory the stand-in for an emulator holds.
 */

let folder = '';
let parts: MadeUpParts;
let disc: MadeUpDisc;
beforeAll(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-made-up-test-'));
    parts = await madeUpParts(folder);
    disc = makeDisc(parts);
});
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

/* the disc as the PlayStation's own reader has it */
function discRead() {
    const read = readPsxDisc(sliceReaderOf(disc.image));
    if (read === null) throw new Error('not a disc');
    return read;
}

/* what the made-up game's own folders are called: a copy of Node is over 100 MB, so none may stay */
const foldersLeft = () =>
    fs.readdirSync(folder).filter(name => /^mabel-made-up-(parts|emulator)-/.test(name));

describe('WINDOWS-35: the made-up game', () => {
    it('is a disc Mabel identifies where the plugin looks, by the build and sha1 the plugin names', async () => {
        const home = path.join(folder, 'home');
        placeDisc(home, disc);
        const file = path.join(home, 'Games', 'Made up', MADE_UP.disc);
        const image = psxPlatform.identify([file]);
        expect(image?.buildId).toBe(disc.buildId);
        expect(await image?.sha1()).toBe(disc.sha1);
        const [build] = makePlugin(parts, disc, '1.0.0').manifest.games[0]?.builds ?? [];
        expect(build).toMatchObject({ kind: 'image', id: disc.buildId, sha1: disc.sha1 });
    });

    it('has a plugin the core loads, which reads the game and nothing else as it', async () => {
        const releases = path.join(folder, 'plugin');
        const release = makePlugin(parts, disc, '1.0.0');
        publishPlugin(releases, release);
        const published: unknown = JSON.parse(
            fs.readFileSync(path.join(releases, '1.0.0', 'manifest.json'), 'utf8'),
        );
        expect(PluginManifestSchema.parse(published)).toEqual(release.published);
        const unpacked = path.join(folder, 'unpacked');
        for (const { name, data } of readZip(release.zip)) {
            const file = path.join(unpacked, name);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, data);
        }
        const loaded = inspectPlugin(
            await loadQuickJs(),
            path.join(unpacked, MADE_UP.plugin),
            PluginManifestSchema.parse(release.manifest),
            { coreVersion: '9.9.9', log: () => {}, now: () => 0 },
        );
        if (typeof loaded === 'string') throw new Error(loaded);
        const emulator = fakePsxEmulator(disc.exe);
        const ram = findPsxRam(emulator, discRead());
        if (ram === null) throw new Error("the console's memory wasn't found");
        const session = loaded.live.sources[0]?.createSession(
            new PsxMemory(emulator, ram, discRead(), []),
        );
        expect(session?.poll()).toMatchObject({ phase: 'in_stage', locationId: 'made-up-place' });
        emulator.ram.fill(0);
        expect(session?.poll()).toBeNull();
        loaded.dispose();
    });

    it('the newest release is the last one published', () => {
        const releases = path.join(folder, 'plugin-two');
        publishPlugin(releases, makePlugin(parts, disc, '1.0.0'));
        publishPlugin(releases, makePlugin(parts, disc, '1.1.0'));
        expect(fs.readFileSync(path.join(releases, 'latest'), 'utf8')).toBe('1.1.0');
    });

    it('its emulator runs under the name Mabel opens, until it is closed, and leaves no folder', async () => {
        /* the bundled parts' folder went as they were loaded */
        expect(foldersLeft()).toEqual([]);
        const emulator = startEmulator(parts, disc, folder);
        await emulator.ready;
        expect(foldersLeft()).toHaveLength(1);
        expect(() => process.kill(emulator.pid, 0)).not.toThrow();
        await emulator.close();
        expect(() => process.kill(emulator.pid, 0)).toThrow();
        expect(foldersLeft()).toEqual([]);
        expect(psxPlatform.windowsEmulators).toContain('retroarch.exe');
    });
});
