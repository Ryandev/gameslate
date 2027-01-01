import fs from 'node:fs';
import path from 'node:path';
import { osFor, startGivenOs } from '@mabelguide/sources';
import { beforeAll, describe, expect, it } from 'vitest';
import { pluginPermissions, type GameBuild, type PluginManifest } from '@mabelguide/sdk';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
import { ReadingConsents } from '../attach/reading-consents.js';
import { decide } from '../attach/consent-decision.js';
import { addedHere } from '../config/permissions-here.js';
import { installLatest, LATEST, root, setup, versionOn } from '../testing/install-harness.js';
import { makeRelease } from '../testing/plugin-release.js';
import { buildAllowHooks } from './build-allow-hooks.js';
import type { PluginInstaller } from './installer.js';
import { readInstallState } from './install-state.js';

/*
 * An image turned into a program waits, whatever its name (SETTINGS-905), and an Allow given for a
 * build id never outlives the kind it was given for (SETTINGS-906): through the real installer and
 * the real answer of `decide`.
 */

const linux = osFor('linux');
let windows = false;
beforeAll(() => {
    startGivenOs({
        ...linux,
        get network() {
            return { ...linux.network, findsRunningGames: windows };
        },
    });
});

const GAME = 'demo-game';
const consentsOf = () => new ReadingConsents(path.join(root, 'config'), () => {});
const OTHER: GameBuild = { id: 'aaaa', name: 'game', kind: 'program' };
const IMAGE: GameBuild = { id: 'CZLE.2', name: 'ZELDA', kind: 'image', sha1: 'c'.repeat(40) };
/* the same build id read as a program, under each way a program may be named */
const NAMES = [
    'zelda',
    'ZELDA.EXE',
    'zelda.exe',
    'Zelda.Exe',
    'zelda.eXe',
    'soh.elf',
    'zelda.exe.bin',
];
const asProgram = (name: string): GameBuild => ({ id: IMAGE.id, name, kind: 'program' });

const cardOf = (installer: PluginInstaller) =>
    installer.info('demo', path.join(root, 'plugins/demo'))?.update;

describe('SETTINGS-905: an image turned into a program waits, whatever its name', () => {
    it.each(NAMES)('SETTINGS-905: the list of what an update adds has it, named %s', name => {
        for (const onWindows of [false, true]) {
            windows = onWindows;
            const before: PluginManifest = makeRelease({ builds: [IMAGE] }).manifest;
            const after: PluginManifest = makeRelease({ builds: [asProgram(name)] }).manifest;
            const accepted = pluginPermissions(before, PERMISSION_CONTEXT);
            expect(addedHere(accepted, after), `windows ${onWindows}`).toHaveLength(1);
        }
        windows = false;
    });

    it.each(NAMES)(
        'SETTINGS-905: an installed plugin does not update by itself, named %s',
        async name => {
            const s = setup();
            const installer = await installLatest(s, { builds: [IMAGE] });
            s.latest({ version: '1.1.0', builds: [asProgram(name)] });
            await installer.checkForUpdates();
            await installer.applyWaitingUpdates();
            expect(versionOn()).toBe('1.0.0');
            expect(cardOf(installer)?.wants).toHaveLength(1);
        },
    );

    it('SETTINGS-905: a program that stays a program, or a build never accepted, is as before', () => {
        windows = false;
        const plain = makeRelease({ builds: [asProgram('zelda.exe')] }).manifest;
        expect(addedHere([], plain)).toEqual([]);
        expect(addedHere(pluginPermissions(plain, PERMISSION_CONTEXT), plain)).toEqual([]);
    });
});

describe('SETTINGS-906: an Allow for a build id never outlives its kind', () => {
    const entryFor = (builds: string[], listed: string[], answer: 'allow' | 'never' = 'allow') => ({
        pluginId: 'demo',
        gameId: GAME,
        builds,
        listed,
        answer,
    });
    const buildsNow = (list: GameBuild[]) =>
        list.map(b => ({ id: b.id, name: b.name, kind: b.kind }));
    const decision = (list: GameBuild[]) =>
        decide({
            blocked: false,
            buildId: IMAGE.id,
            builds: buildsNow(list),
            entries: consentsOf().now().entries,
            answeredNoBuild: false,
            notNowFirst: false,
            notNowUpdate: false,
        });
    const updateNow = async (installer: PluginInstaller) => {
        await installer.checkForUpdates();
        /* a version asking for nothing new may have installed at the check; one that waits takes a press */
        const sha = cardOf(installer)?.sha256;
        if (sha !== undefined) await installer.update('demo', sha);
    };

    it.each(NAMES)(
        'SETTINGS-906: an Allow for a build id does not cover it as a program named %s',
        async name => {
            const s = setup();
            const installer = await installLatest(s, { builds: [OTHER, IMAGE] });
            consentsOf().record(entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]), true);
            expect(decision([OTHER, IMAGE]).kind).toBe('read');
            s.latest({ version: '1.1.0', builds: [OTHER, asProgram(name)] });
            await updateNow(installer);
            expect(versionOn()).toBe('1.1.0');
            expect(['ask', 'paused']).toContain(decision([OTHER, asProgram(name)]).kind);
            /* the Allow for the other build stays */
            expect(
                consentsOf()
                    .now()
                    .entries.map(e => e.builds),
            ).toEqual([[OTHER.id]]);
        },
    );

    it.each(NAMES)(
        'SETTINGS-906: nor does it when a version between leaves the build out, named %s',
        async name => {
            const s = setup();
            const installer = await installLatest(s, { builds: [OTHER, IMAGE] });
            consentsOf().record(entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]), true);
            s.latest({ version: '1.1.0', builds: [OTHER] });
            await updateNow(installer);
            s.latest({ version: '1.2.0', builds: [OTHER, asProgram(name)] });
            await updateNow(installer);
            expect(versionOn()).toBe('1.2.0');
            expect(['ask', 'paused']).toContain(decision([OTHER, asProgram(name)]).kind);
        },
    );

    it('SETTINGS-906: an Allow for a build id does not cover it as an image', async () => {
        const s = setup();
        const installer = await installLatest(s, { builds: [OTHER, asProgram('zelda')] });
        consentsOf().record(entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]), true);
        s.latest({ version: '1.1.0', builds: [OTHER, IMAGE] });
        await updateNow(installer);
        expect(versionOn()).toBe('1.1.0');
        expect(['ask', 'paused']).toContain(decision([OTHER, IMAGE]).kind);
    });

    it('SETTINGS-906: an update that changes no build keeps its Allow, and a Never stays either way', async () => {
        const s = setup();
        const installer = await installLatest(s, { builds: [OTHER, IMAGE] });
        consentsOf().record(entryFor([OTHER.id], [OTHER.id, IMAGE.id]), true);
        consentsOf().record(entryFor([IMAGE.id], [OTHER.id, IMAGE.id], 'never'), false);
        s.latest({ version: '1.1.0', builds: [OTHER] });
        await updateNow(installer);
        expect(consentsOf().now().entries).toEqual([
            entryFor([OTHER.id], [OTHER.id]),
            entryFor([IMAGE.id], [OTHER.id, IMAGE.id], 'never'),
        ]);
    });

    it('SETTINGS-906: an update that lists the same builds as before touches no answer', async () => {
        const s = setup();
        const installer = await installLatest(s, { builds: [OTHER, IMAGE] });
        consentsOf().record(entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]), true);
        s.latest({ version: '1.1.0', builds: [OTHER, IMAGE] });
        await updateNow(installer);
        expect(consentsOf().now().entries).toEqual([
            entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]),
        ]);
    });

    it('SETTINGS-906: an install refused while the answers cannot be read changes nothing', async () => {
        const s = setup();
        const installer = await installLatest(s, { builds: [OTHER, IMAGE] });
        consentsOf().record(entryFor([IMAGE.id], [IMAGE.id]), true);
        const file = path.join(root, 'config', 'reading-consents.json');
        fs.writeFileSync(file, '{ not json');
        s.latest({ version: '1.1.0', builds: [OTHER] });
        await installer.checkForUpdates();
        await expect(installer.update('demo', cardOf(installer)?.sha256 ?? '')).rejects.toThrow(
            /reading-consents.json/,
        );
        expect(versionOn()).toBe('1.0.0');
    });

    it('SETTINGS-906: an Allow for an id the version in use does not list is not kept when an install adds it as a program', async () => {
        const s = setup();
        const installer = await installLatest(s, { builds: [OTHER] });
        /* left by an older Mabel: the id is in no version's list now */
        consentsOf().record(entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]), true);
        s.latest({ version: '1.1.0', builds: [OTHER, asProgram('zelda')] });
        await updateNow(installer);
        expect(versionOn()).toBe('1.1.0');
        expect(['ask', 'paused']).toContain(decision([OTHER, asProgram('zelda')]).kind);
        expect(consentsOf().now().entries).toEqual([entryFor([OTHER.id], [OTHER.id])]);
    });

    it('SETTINGS-906: an Allow pressed while the install loads is gone once it has loaded', async () => {
        let during: (() => void) | null = null;
        const s = setup({ beforeReload: () => during?.() });
        const installer = await installLatest(s, { builds: [OTHER] });
        s.latest({ version: '1.1.0', builds: [OTHER, asProgram('zelda')] });
        during = () => {
            /* the player's Allow for the id the new version lists as a program, between the forgetting and the load */
            consentsOf().record(entryFor([IMAGE.id], [IMAGE.id]), true);
            during = null;
        };
        await updateNow(installer);
        expect(during).toBeNull();
        expect(versionOn()).toBe('1.1.0');
        expect(consentsOf().now().entries).toEqual([]);
        expect(['ask', 'paused']).toContain(decision([OTHER, asProgram('zelda')]).kind);
    });

    it('SETTINGS-906: while the version in use cannot be read, no Allow of the plugin is kept', async () => {
        const s = setup();
        const installer = await installLatest(s, { builds: [OTHER, IMAGE] });
        consentsOf().record(entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]), true);
        /* unreadable on disk and left out by the loader */
        fs.rmSync(path.join(root, 'plugins/demo'), { recursive: true, force: true });
        s.world.withdrawn = found => found.manifest.version === '1.0.0';
        s.reloadNow();
        s.latest({ version: '1.1.0', builds: [OTHER, IMAGE] });
        await installer.install(LATEST, (await installer.preview(LATEST)).sha256);
        expect(versionOn()).toBe('1.1.0');
        expect(consentsOf().now().entries).toEqual([]);
    });

    it('SETTINGS-906: an Allow for the same id as the same kind is kept, as another kind dropped', async () => {
        const s = setup();
        const installer = await installLatest(s, { builds: [OTHER, IMAGE] });
        consentsOf().record(entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]), true);
        s.latest({ version: '1.1.0', builds: [{ ...OTHER, name: 'game 2' }, IMAGE] });
        await updateNow(installer);
        expect(consentsOf().now().entries).toEqual([
            entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]),
        ]);
        s.latest({ version: '1.2.0', builds: [OTHER, asProgram('zelda')] });
        await updateNow(installer);
        expect(versionOn()).toBe('1.2.0');
        expect(consentsOf().now().entries).toEqual([entryFor([OTHER.id], [OTHER.id])]);
    });

    it('SETTINGS-906: a plugin added over an installed one keeps no Allow pressed while it loads', async () => {
        let during: (() => void) | null = null;
        const s = setup({ beforeReload: () => during?.() });
        const installer = await installLatest(s, { builds: [OTHER] });
        s.latest({ version: '1.1.0', builds: [OTHER] });
        during = () => {
            consentsOf().record(entryFor([OTHER.id], [OTHER.id]), true);
            during = null;
        };
        await installer.install(LATEST, (await installer.preview(LATEST)).sha256);
        expect(during).toBeNull();
        expect(versionOn()).toBe('1.1.0');
        expect(consentsOf().now().entries).toEqual([]);
    });

    it('SETTINGS-906: a version the loader refuses costs the player no Allow', async () => {
        const s = setup();
        const installer = await installLatest(s, { builds: [OTHER, IMAGE] });
        const allow = entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]);
        consentsOf().record(allow, true);
        /* the new version lists the image as a program: applied, it would forget that Allow */
        s.latest({ version: '1.1.0', builds: [OTHER, asProgram('zelda')] });
        s.world.refuse = '1.1.0';
        await expect(updateNow(installer)).rejects.toThrow();
        expect(versionOn()).toBe('1.0.0');
        expect(consentsOf().now().entries).toEqual([allow]);
    });

    it('SETTINGS-906: when the answers fail to save, the install is refused and the old version is back with its Allow', async () => {
        let during: (() => void) | null = null;
        const s = setup({ beforeReload: () => during?.() });
        const installer = await installLatest(s, { builds: [OTHER, IMAGE] });
        const allow = entryFor([OTHER.id, IMAGE.id], [OTHER.id, IMAGE.id]);
        consentsOf().record(allow, true);
        const answersFile = path.join(root, 'config', 'reading-consents.json');
        const saved = fs.readFileSync(answersFile, 'utf8');
        /* the new version lists the image as a program, so the save has an Allow to forget */
        s.latest({ version: '1.1.0', builds: [OTHER, asProgram('zelda')] });
        /* the answers file is damaged while the new version loads: the first look at it was fine */
        during = () => {
            fs.writeFileSync(answersFile, '{ not json');
            during = null;
        };
        await expect(
            installer.install(LATEST, (await installer.preview(LATEST)).sha256),
        ).rejects.toThrow(/1\.1\.0 was not installed, because a saved answer could not be updated/);
        expect(during).toBeNull();
        expect(versionOn()).toBe('1.0.0');
        expect(readInstallState(root).plugins['demo']?.version).toBe('1.0.0');
        expect(readInstallState(root).loading).toBeNull();
        fs.writeFileSync(answersFile, saved);
        expect(consentsOf().now().entries).toEqual([allow]);
    });

    it("SETTINGS-906: a damaged answers file refuses the install before anything changes, through the daemon's own hooks", async () => {
        const s = setup();
        const installer = await installLatest(s, { builds: [OTHER] });
        const answersFile = path.join(root, 'config', 'reading-consents.json');
        fs.writeFileSync(answersFile, '{ not json');
        s.latest({ version: '1.1.0', builds: [OTHER] });
        const reloads = s.world.reloads;
        await expect(
            installer.install(LATEST, (await installer.preview(LATEST)).sha256),
        ).rejects.toThrow();
        expect(versionOn()).toBe('1.0.0');
        expect(s.world.reloads).toBe(reloads);
        expect(fs.readFileSync(answersFile, 'utf8')).toBe('{ not json');
    });

    it('SETTINGS-906: the daemon gives the installer both hooks, from its consent desk', () => {
        const calls: string[] = [];
        const hooks = buildAllowHooks({
            keepBuildAllows: (id, kept) => calls.push(`keep ${id} ${kept.length}`),
            checkAllowsWritable: () => calls.push('check'),
        });
        hooks.checkBuildAllows();
        hooks.keepBuildAllows('demo', [{ gameId: GAME, buildId: OTHER.id }]);
        expect(calls).toEqual(['check', 'keep demo 1']);
    });

    it('SETTINGS-906: cli.ts hands the installer those hooks, the desk in use', () => {
        const cli = fs.readFileSync(path.join(import.meta.dirname, '../cli/cli.ts'), 'utf8');
        expect(cli).toContain('...buildAllowHooks(daemon.consent),');
    });
});
