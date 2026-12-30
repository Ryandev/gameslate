import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { minSdkProblem } from '@mabelguide/sdk';
import type { PluginLock } from '../tools/pin-plugin.mjs';
import { INDEX_FILE, indexText } from '../tools/known-plugins-index.mjs';
import { KNOWN_PLUGINS } from '../packages/daemon/src/install/known-plugins.js';

/*
 * The core's index of known plugins (SETTINGS-86 to 88) against plugins.lock.json and the
 * manifest copies of the pinned releases: a pin can't be committed with a stale index.
 */

const read = <T>(path: URL): T => JSON.parse(fs.readFileSync(path, 'utf8')) as T;
const lock = read<PluginLock>(new URL('../plugins.lock.json', import.meta.url));
const copy = (id: string) =>
    read<{ id: string; version: string }>(
        new URL(`./fixtures/plugin-manifests/${id}.json`, import.meta.url),
    );

describe('the index of known plugins', () => {
    it('SETTINGS-88: is exactly what tools/known-plugins-index.mjs makes of the lock and the pinned manifests', () => {
        expect(fs.readFileSync(INDEX_FILE, 'utf8')).toBe(indexText(lock, copy));
    });

    it('SETTINGS-88: fails to generate when a manifest copy is not the pinned version', () => {
        expect(() => indexText(lock, id => ({ ...copy(id), version: '0.0.1' }))).toThrow(
            /the lock pins/,
        );
    });

    it('SETTINGS-86: names each pin once, with its zip and the manifest of that release', () => {
        expect(KNOWN_PLUGINS.map(k => k.id)).toEqual(lock.plugins.map(p => p.id));
        for (const k of KNOWN_PLUGINS) {
            expect(k.manifest.id).toBe(k.id);
            expect(k.manifest.version).toBe(k.version);
            expect(k.manifest.games.length).toBeGreaterThan(0);
            expect(k.manifest.bundle).toBeUndefined();
        }
    });

    it.each(KNOWN_PLUGINS.map(k => [k.id, k] as const))(
        'SETTINGS-87: %s names a GitHub release zip of its repo and its own version',
        (_id, k) => {
            expect(k.url).toBe(
                `https://github.com/${k.repo}/releases/download/v${k.version}/${k.id}-${k.version}.zip`,
            );
        },
    );

    it('SETTINGS-88: no pinned plugin needs a newer sdk than the core carries', () => {
        expect(KNOWN_PLUGINS.flatMap(k => minSdkProblem(k.manifest) ?? [])).toEqual([]);
    });
});
