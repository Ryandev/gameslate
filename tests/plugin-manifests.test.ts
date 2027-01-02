import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    PluginManifestSchema,
    pluginPermissions,
    SDK_API,
    type PluginManifest,
} from '@mabelguide/sdk';
import { hasWholeKind } from '../packages/daemon/src/game-folders/folder-checks.js';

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

/* the folders marked `partial` of every pinned game, by whether the PC may build from them by itself */
const partial = (wholeKind: boolean) =>
    [...manifests.values()].flatMap(plugin =>
        plugin.games.flatMap(game =>
            game.inputs
                .filter(at => at.partial === true && hasWholeKind(game, at) === wholeKind)
                .map(at => `${game.id}: ${at.label}`),
        ),
    );

describe('the pinned plugin releases', () => {
    it("MAP-662: of every game's folders for some of the maps only Doom's own WADs are built from: never a ROM for icons, nor Demon's Souls' pictures", () => {
        expect(partial(true)).toEqual(['doom: Freedoom, or your own Doom WADs']);
        expect(partial(false).map(at => at.split(':')[0])).toEqual([
            'demons-souls',
            'demons-souls',
            'demons-souls',
            'ship-of-harkinian',
            '2ship2harkinian',
        ]);
    });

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

    /* the change each plugin repo makes: its images' sha1s, every build's kind, the new contract */
    it("SETTINGS-48, SETTINGS-832: every release is at the core's contract, says every build's kind and pins every image", () => {
        expect(manifests.size).toBeGreaterThan(0);
        for (const m of manifests.values()) {
            expect(m.sdkApi, m.id).toBe(SDK_API);
            for (const b of m.games.flatMap(g => g.builds ?? [])) {
                expect(b.kind, `${m.id} ${b.id}`).toBeDefined();
                if (b.kind !== 'image') continue;
                /* one image, or a list of its good copies (SETTINGS-827) */
                const images = b.sha1s ?? [b.sha1];
                expect(images.length, `${m.id} ${b.id}`).toBeGreaterThan(0);
                for (const sha1 of images)
                    expect(sha1, `${m.id} ${b.id}`).toMatch(/^[0-9a-f]{40}$/);
            }
        }
    });
});
