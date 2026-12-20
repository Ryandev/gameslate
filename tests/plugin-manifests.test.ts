import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    PluginManifestSchema,
    pluginPermissions,
    SDK_API,
    type PluginManifest,
} from '@gameslate/sdk';
import { PLATFORMS } from '@gameslate/sources';
import { headerOnlyGames, headerOnlyWarning } from '../packages/daemon/src/config/build-pins.js';

/*
 * The manifests of the plugin releases pinned in plugins.lock.json (copies: `yarn build` fetches
 * the releases, which a check can't rely on), held to what the core expects of them since builds
 * became required and say their kind (SETTINGS-47..48). Re-pinning a release means copying its
 * manifest here: the first test fails until then.
 */

const FIXTURES = new URL('./fixtures/plugin-manifests/', import.meta.url);
const lock: { plugins: Array<{ id: string; version: string }> } = JSON.parse(
    fs.readFileSync(new URL('../plugins.lock.json', import.meta.url), 'utf8'),
);
const manifests = new Map(
    lock.plugins.map(p => [
        p.id,
        PluginManifestSchema.parse(
            JSON.parse(fs.readFileSync(new URL(`${p.id}.json`, FIXTURES), 'utf8')),
        ),
    ]),
);
const manifest = (id: string): PluginManifest => {
    const m = manifests.get(id);
    if (!m) throw new Error(`no manifest for ${id}`);
    return m;
};

describe('the pinned plugin releases', () => {
    it('are the versions plugins.lock.json pins', () => {
        expect(lock.plugins.map(p => [p.id, manifest(p.id).version])).toEqual(
            lock.plugins.map(p => [p.id, p.version]),
        );
    });

    it('SETTINGS-47: list builds for every game, so none is refused for listing none', () => {
        for (const m of manifests.values()) {
            expect(m.games.filter(g => !g.builds?.length).map(g => g.id)).toEqual([]);
            expect(pluginPermissions(m).filter(p => p.key.startsWith('memory:'))).toHaveLength(
                m.games.flatMap(g => g.builds ?? []).length,
            );
        }
    });

    /* which releases read a game inside an emulator is theirs to say: this holds the warning to
     * exactly those games, whatever they are */
    it('SETTINGS-50: warn on exactly the contract-4 games read inside an emulator, by their titles', () => {
        const owned = (id: string) => PLATFORMS.some(p => p.ownsBuildId(id));
        for (const m of manifests.values()) {
            const emulated = m.games.filter(g => (g.builds ?? []).some(b => owned(b.id)));
            const titles = m.sdkApi === SDK_API - 1 ? emulated.map(g => g.title) : [];
            expect(headerOnlyGames(m, PLATFORMS)).toEqual(titles);
            expect(headerOnlyWarning(titles)).toBe(
                titles.length
                    ? `Reads ${titles.join(', ')} by its header only: update the plugin to pin the exact image. GameSlate stops loading it at plugin contract ${SDK_API + 1}.`
                    : null,
            );
        }
        /* The pinned releases read games inside an emulator, so an empty warning above is a
         * result, not a loop over nothing. Since ps1 0.4.0 (2026-12-14) none is at the older
         * contract; the warning firing is held by build-pins.test.ts's hand-made manifests. */
        expect(
            [...manifests.values()].some(m =>
                m.games.some(g => (g.builds ?? []).some(b => owned(b.id))),
            ),
        ).toBe(true);
    });

    /* the change each plugin repo makes: its images' sha1s, every build's kind, the new contract */
    it("SETTINGS-48: a release at the new contract says every build's kind and pins every image", () => {
        const current = [...manifests.values()].filter(m => m.sdkApi === SDK_API);
        for (const m of current) {
            expect(headerOnlyGames(m, PLATFORMS)).toEqual([]);
            for (const b of m.games.flatMap(g => g.builds ?? [])) {
                expect(b.kind, `${m.id} ${b.id}`).toBeDefined();
                if (b.kind === 'image') expect(b.sha1, `${m.id} ${b.id}`).toMatch(/^[0-9a-f]{40}$/);
            }
        }
    });

    it('SETTINGS-48: an older release loads at the new contract once each build says its kind and each image its sha1', () => {
        const older = [...manifests.values()].filter(m => m.sdkApi < SDK_API);
        for (const m of older) {
            const raw: { games: object[] } = JSON.parse(
                fs.readFileSync(new URL(`${m.id}.json`, FIXTURES), 'utf8'),
            );
            const next = {
                ...raw,
                sdkApi: SDK_API,
                games: m.games.map((g, i) => ({
                    ...raw.games[i],
                    builds: (g.builds ?? []).map(b =>
                        PLATFORMS.some(p => p.ownsBuildId(b.id))
                            ? { ...b, kind: 'image', sha1: '0'.repeat(40) }
                            : { ...b, kind: 'program' },
                    ),
                })),
            };
            const parsed = PluginManifestSchema.parse(next);
            expect(headerOnlyGames(parsed, PLATFORMS)).toEqual([]);
            expect(() => PluginManifestSchema.parse({ ...raw, sdkApi: SDK_API })).toThrow(
                /doesn't say its kind/,
            );
        }
    });
});
