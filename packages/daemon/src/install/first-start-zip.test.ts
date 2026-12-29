import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { firstStartRig, pinFor, savedState, wantedFile } from '../testing/first-start-rig.js';
import { FirstStartInstall } from './first-start.js';

/*
 * The file a hand-unpacked zip carries names every plugin and says it came from the zip: it never
 * replaces a choice already recorded (PLUGINS-81). The installer's own file has no such mark.
 */

const write = (ids: string[], installId: string, fromZip: boolean) =>
    fs.writeFileSync(
        wantedFile(),
        JSON.stringify({ installId, ids, ...(fromZip ? { fromZip } : {}) }),
    );

describe('PLUGINS-81: the zip carries its own plugins-wanted.json', () => {
    it("PLUGINS-81: a zip's file never replaces a choice already recorded", async () => {
        const { make, requests } = firstStartRig([pinFor('demo'), pinFor('other')]);
        write(['demo'], 'installer-1', false);
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(requests).toHaveLength(1);
        /* the player removed nothing here; a zip unpacked over the folder brings "all" */
        write(['demo', 'other'], 'zip-9', true);
        const next = make();
        await new FirstStartInstall(next, wantedFile()).start();
        expect(savedState().chosen).toEqual({ installId: 'installer-1', ids: ['demo'] });
        expect(next.wanted()).toEqual({});
        expect(requests).toHaveLength(1);
    });

    it("PLUGINS-81: a zip's file with no choice recorded is read: all, by a file that says so", async () => {
        const { make, requests } = firstStartRig([pinFor('demo'), pinFor('other')]);
        write(['demo', 'other'], 'zip-1', true);
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(savedState().chosen).toEqual({ installId: 'zip-1', ids: ['demo', 'other'] });
        expect(requests).toHaveLength(2);
    });

    it("PLUGINS-81: the installer's own new file, with no mark, still replaces the choice", async () => {
        const { make } = firstStartRig([pinFor('demo'), pinFor('other')]);
        write(['demo'], 'zip-1', true);
        await new FirstStartInstall(make(), wantedFile()).start();
        write(['other'], 'installer-2', false);
        await new FirstStartInstall(make(), wantedFile()).start();
        expect(savedState().chosen).toEqual({ installId: 'installer-2', ids: ['other'] });
    });

    it('PLUGINS-81: a mark that is not exactly true is a file that cannot be read', async () => {
        const { make } = firstStartRig([pinFor('demo')]);
        fs.writeFileSync(
            wantedFile(),
            JSON.stringify({ installId: 'z', ids: ['demo'], fromZip: 'yes' }),
        );
        const installer = make();
        await new FirstStartInstall(installer, wantedFile()).start();
        expect(installer.choiceProblem).toMatch(/fromZip/);
        expect(savedState().chosen).toBeNull();
    });
});
