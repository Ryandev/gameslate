import { describe, expect, it } from 'vitest';
import { firstStartRig, pinFor } from '../testing/first-start-rig.js';
import { makeRelease } from '../testing/plugin-release.js';
import { root } from '../testing/install-harness.js';
import { readInstallState } from './install-state.js';
import { latestManifestUrl, releaseZipUrl } from './known-plugins.js';
import { GITHUB_ADDRESS_SENTENCE } from './address.js';

/*
 * Add by address (PLUGINS-104): what the PC fetches, when, and which plugin an address installs.
 * Only a preview or an install (each after the player presses Add or Install) fetches; the
 * address alone, scanned or typed, is text.
 */

const OURS = 'https://github.com/o/mabel-demo';
const STRANGER = 'https://github.com/x/stranger';

function rig() {
    const pin = pinFor('demo');
    const r = firstStartRig([pin]);
    /* a stranger's release under the same id, in a repository of its own */
    const theirs = makeRelease({ id: 'demo', games: ['demo-game'], version: '2.0.0' });
    const zipUrl = releaseZipUrl('x/stranger', 'demo', '2.0.0');
    const published = {
        ...theirs.published,
        bundle: { ...(theirs.published as { bundle: object }).bundle, url: zipUrl },
    };
    r.s.routes.set(latestManifestUrl('x/stranger'), JSON.stringify(published));
    r.s.routes.set(zipUrl, theirs.zip);
    return { ...r, pin, theirs, zipUrl };
}

describe('PLUGINS-104: Add by address', () => {
    it("a repository address is fetched as that repository's manifest link, and nothing else first", async () => {
        const { make, requests } = rig();
        const installer = make();
        const { fetches } = await installer.previewAddress(STRANGER);
        expect(requests).toEqual([latestManifestUrl('x/stranger')]);
        expect(fetches).toMatchObject({
            url: latestManifestUrl('x/stranger'),
            host: 'github.com',
        });
    });

    it('a refused address makes no request', async () => {
        const { make, requests } = rig();
        const installer = make();
        await expect(installer.previewAddress(`${STRANGER}?ref=main`)).rejects.toThrow(
            GITHUB_ADDRESS_SENTENCE,
        );
        await expect(installer.install(`${STRANGER}#x`, 'a'.repeat(64))).rejects.toThrow(
            GITHUB_ADDRESS_SENTENCE,
        );
        expect(requests).toEqual([]);
    });

    it('a zip a github.com address names on another host is refused', async () => {
        const { make, s, theirs } = rig();
        const evil = 'https://evil.example/demo-2.0.0.zip';
        s.routes.set(
            latestManifestUrl('x/stranger'),
            JSON.stringify({
                ...theirs.published,
                bundle: { ...(theirs.published as { bundle: object }).bundle, url: evil },
            }),
        );
        s.routes.set(evil, theirs.zip);
        const installer = make();
        const { preview } = await installer.previewAddress(STRANGER);
        await expect(installer.install(STRANGER, preview.sha256)).rejects.toThrow(/refused/);
    });

    it("the address of one of ours shows the index's pin with no request, and installs the index plugin", async () => {
        const { make, requests, pin, s } = rig();
        /* what the address serves is not what is installed: the index's pin is */
        s.routes.set(latestManifestUrl('o/mabel-demo'), '{"id":"demo"}');
        const installer = make();
        const { preview, fetches } = await installer.previewAddress(OURS);
        expect(requests).toEqual([]);
        expect(preview.sha256).toBe(pin.entry.sha256);
        expect(fetches.replacesUrl).toBeNull();
        await installer.install(OURS, preview.sha256);
        expect(requests).toEqual([pin.entry.url]);
        expect(readInstallState(root).plugins['demo']?.kind).toBe('index');
    });

    it('an id installed from another address: the old and the new address are named', async () => {
        const { make, pin } = rig();
        const installer = make();
        await installer.installKnown('demo', pin.entry.sha256);
        const { preview, fetches } = await installer.previewAddress(STRANGER);
        expect(preview.knownAs).not.toBeNull();
        expect(fetches.url).toBe(latestManifestUrl('x/stranger'));
        expect(fetches.replacesUrl).toBe(latestManifestUrl('o/mabel-demo'));
    });
});
