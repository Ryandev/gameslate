import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { firstStartRig, pinFor, savedState, wantedFile } from '../testing/first-start-rig.js';
import { root } from '../testing/install-harness.js';
import { FirstStartInstall } from './first-start.js';
import { NOTHING_INSTALLED, STATE_FILE, type InstallState } from './install-state.js';

/*
 * A choice recorded by a build that held plugins (so `wanted` was left empty), read by a build
 * that holds none (PLUGINS-91, 67): what the choice names and nothing has is wanted again.
 */

const recorded = (over: Partial<InstallState>) =>
    fs.writeFileSync(
        path.join(root, STATE_FILE),
        JSON.stringify({
            ...NOTHING_INSTALLED,
            chosen: { installId: 'one', ids: ['demo', 'other'] },
            ...over,
        }),
    );

describe('PLUGINS-91: a recorded choice whose plugins are not here', () => {
    it('PLUGINS-91: names ids, no plugin installed, nothing hidden or removed: both are fetched, and no new file is needed', async () => {
        const { requests, make } = firstStartRig([pinFor('demo'), pinFor('other')]);
        recorded({});
        expect(fs.existsSync(wantedFile())).toBe(false);
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(requests.map(r => path.basename(r)).sort()).toEqual([
            'demo-1.0.0.zip',
            'other-1.0.0.zip',
        ]);
        expect(Object.keys(savedState().plugins).sort()).toEqual(['demo', 'other']);
    });

    it('PLUGINS-91, 67: a hidden id, an id the player removed and an id the index no longer holds are not fetched', async () => {
        const { requests, make } = firstStartRig([pinFor('demo'), pinFor('other')]);
        recorded({
            chosen: { installId: 'one', ids: ['demo', 'other', 'gone'] },
            hidden: ['demo'],
            removed: ['other'],
        });
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(requests).toEqual([]);
        expect(savedState().wanted).toEqual({});
    });

    it('PLUGINS-91, 67: a plugin the player removes after the fetch is not fetched again at the next start', async () => {
        const { requests, make } = firstStartRig([pinFor('demo'), pinFor('other')]);
        recorded({});
        const installer = make();
        await new FirstStartInstall(installer, wantedFile()).start();
        await installer.remove('demo');
        expect(requests).toHaveLength(2);
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(requests).toHaveLength(2);
        expect(savedState().plugins.demo).toBeUndefined();
        expect(savedState().removed).toEqual(['demo']);
    });

    it('PLUGINS-91: a plugin that is here is not fetched again', async () => {
        const pin = pinFor('demo');
        const { requests, make } = firstStartRig([pin, pinFor('other')]);
        await make().installKnown('demo', pin.entry.sha256);
        const seen = requests.length;
        recorded({ chosen: { installId: 'one', ids: ['demo'] }, plugins: savedState().plugins });
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(requests).toHaveLength(seen);
    });
});
