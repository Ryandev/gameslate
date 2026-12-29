import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { root, setup } from '../testing/install-harness.js';
import {
    firstStartRig,
    ManualClock,
    pinFor,
    savedState,
    settled,
    wantedFile,
    writeChoice,
} from '../testing/first-start-rig.js';
import { FirstStartInstall } from './first-start.js';
import { settleAtStart } from './install-recovery.js';
import { PluginInstaller } from './installer.js';
import { writeInstallState } from './install-state.js';

/*
 * What the lead's review of the first-start install found (PLUGINS-61 to 67): a retry timer that
 * spun while another plugin downloaded, a hidden preset coming back, a plugin that ends the
 * process fetched at every start, and an id the index no longer holds.
 */

class CountingClock extends ManualClock {
    arms = 0;
    override after(ms: number, fn: () => void): () => void {
        this.arms++;
        if (this.arms > 50) throw new Error('timers armed without end');
        return super.after(ms, fn);
    }
}

const NOT_LOADED = "it didn't load";

describe('PLUGINS-65: the retry timer does not spin behind another download', () => {
    it('PLUGINS-65: a due plugin queued behind a slow one arms a bounded number of timers', async () => {
        const [a, b] = [pinFor('alpha'), pinFor('beta')];
        const rig = firstStartRig([a, b]);
        const held = new Map<string, () => void>();
        const holding = new Set<string>();
        const make = () =>
            new PluginInstaller({
                ...rig.s.options(),
                fetch: async url => {
                    rig.requests.push(url);
                    if (holding.has(url)) await new Promise<void>(r => held.set(url, r));
                    throw new Error('the network is down');
                },
            });
        writeChoice(['alpha', 'beta']);
        const clock = new CountingClock();
        const loop = new FirstStartInstall(make(), wantedFile(), clock);
        holding.add(b.entry.url);
        const started = loop.start();
        await settled();
        /* alpha failed and waits; beta's download is held. Alpha's retry joins the queue behind it */
        holding.add(a.entry.url);
        await clock.advance(15_000);
        const before = clock.arms;
        held.get(b.entry.url)?.();
        await settled();
        await clock.advance(1);

        expect(clock.arms - before).toBeLessThan(5);
        held.get(a.entry.url)?.();
        loop.stop();
        await started;
    });
});

describe('PLUGINS-67: a hidden built-in plugin does not come back', () => {
    const preset = pinFor('alpha');

    it('PLUGINS-67: a hidden preset the file names is never wanted and never fetched', async () => {
        const s = setup({ known: [preset.entry] });
        const requests: string[] = [];
        s.routes.set(preset.entry.url, preset.release.zip);
        writeInstallState(root, { ...savedState(), hidden: ['alpha'] });
        const installer = new PluginInstaller({
            ...s.options(),
            fetch: url => (requests.push(url), s.net.fetch(url)),
        });
        writeChoice(['alpha']);
        await installer.adoptChoice(wantedFile());
        expect(installer.wanted()).toEqual({});
        expect(requests).toEqual([]);
    });

    it('PLUGINS-67: hiding a preset after it was wanted drops it from wanted', async () => {
        const s = setup({ known: [preset.entry] });
        const live: Array<{ manifest: typeof preset.release.manifest; dir: string }> = [];
        const installer = new PluginInstaller({ ...s.options(), loaded: () => live });
        writeChoice(['alpha']);
        await installer.adoptChoice(wantedFile());
        expect(Object.keys(installer.wanted())).toEqual(['alpha']);
        live.push({ manifest: preset.release.manifest, dir: '/presets/x' });
        await installer.setHidden('alpha', true);
        expect(installer.wanted()).toEqual({});
    });

    it('PLUGINS-67: an id hidden while it was wanted is not fetched by a try', async () => {
        const s = setup({ known: [preset.entry] });
        const requests: string[] = [];
        s.routes.set(preset.entry.url, preset.release.zip);
        const options = () => ({
            ...s.options(),
            fetch: (url: string) => (requests.push(url), s.net.fetch(url)),
        });
        writeChoice(['alpha']);
        await new PluginInstaller(options()).adoptChoice(wantedFile());
        writeInstallState(root, { ...savedState(), hidden: ['alpha'] });
        const again = new PluginInstaller(options());
        expect((await again.installWanted('alpha')).kind).toBe('here');
        expect(requests).toEqual([]);
        expect(again.wanted()).toEqual({});
    });
});

describe('PLUGINS-64: a wanted plugin that ended the process is not fetched again', () => {
    const pin = pinFor('alpha');

    /* the state a start finds: wanted, no plugin record, and the mark of the install that died */
    async function afterCrash(markSha: string) {
        const rig = firstStartRig([pin]);
        writeChoice(['alpha']);
        await rig.make().adoptChoice(wantedFile());
        writeInstallState(root, {
            ...savedState(),
            loading: {
                id: 'alpha',
                working: null,
                next: pin.release.manifest.version,
                sha256: markSha,
            },
        });
        settleAtStart(root);
        return rig;
    }

    it('PLUGINS-64: the start keeps the mark at the wanted entry and fetches nothing', async () => {
        const rig = await afterCrash(pin.entry.sha256);
        expect(savedState().wanted['alpha']).toMatchObject({
            failedSha256: pin.entry.sha256,
            reason: expect.stringContaining(NOT_LOADED),
        });
        const loop = new FirstStartInstall(rig.make(), wantedFile(), new ManualClock());
        await loop.start();
        expect(rig.requests).toEqual([]);
        expect(Object.keys(savedState().wanted)).toEqual(['alpha']);
    });

    it('PLUGINS-66: Try again tries it at once, whatever the mark says', async () => {
        const rig = await afterCrash(pin.entry.sha256);
        const loop = new FirstStartInstall(rig.make(), wantedFile(), new ManualClock());
        await loop.start();
        expect((await loop.tryAgain('alpha')).kind).toBe('installed');
        expect(rig.requests).toEqual([pin.entry.url]);
    });

    it('PLUGINS-64: a pin other than the one that failed is tried by the start', async () => {
        const rig = await afterCrash('a'.repeat(64));
        const loop = new FirstStartInstall(rig.make(), wantedFile(), new ManualClock());
        await loop.start();
        expect(rig.requests).toEqual([pin.entry.url]);
        expect(savedState().plugins['alpha']).toBeDefined();
    });
});

describe('PLUGINS-67: an id the index no longer holds', () => {
    it('PLUGINS-67: is dropped from wanted when tried, with no throw', async () => {
        const pin = pinFor('alpha');
        const rig = firstStartRig([pin]);
        writeChoice(['alpha']);
        await rig.make().adoptChoice(wantedFile());
        const s = setup({ known: [] });
        const later = new PluginInstaller({ ...s.options() });
        expect((await later.installWanted('alpha')).kind).toBe('failed');
        expect(later.wanted()).toEqual({});
        expect(fs.existsSync(path.join(root, 'plugins'))).toBe(false);
    });
});
