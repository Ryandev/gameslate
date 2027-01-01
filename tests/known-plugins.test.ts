import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { minSdkProblem } from '@mabelguide/sdk';
import type { PluginLock } from '../tools/pin-plugin.mjs';
import { INDEX_FILE, indexText } from '../tools/known-plugins-index.mjs';
import { KNOWN_PLUGINS, KnownEntrySchema } from '../packages/daemon/src/install/known-plugins.js';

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

describe('PLUGINS-99: the index may list what is taken back', () => {
    const WITHDRAWN = { versions: ['0.0.9'], sha256: ['a'.repeat(64)] };
    const first = lock.plugins[0];
    const withLock = {
        ...lock,
        plugins: lock.plugins.map(p => (p === first ? { ...p, withdrawn: WITHDRAWN } : p)),
    };

    it('writes a pin\u2019s withdrawn lists into its index entry, and only that entry', () => {
        const made = JSON.parse(indexText(withLock, copy)) as {
            plugins: Array<{ id: string; withdrawn?: unknown }>;
        };
        expect(made.plugins[0]?.withdrawn).toEqual(WITHDRAWN);
        expect(made.plugins.slice(1).some(p => p.withdrawn !== undefined)).toBe(false);
    });

    it('lists none in the committed index while nothing is withdrawn', () => {
        expect(KNOWN_PLUGINS.some(k => k.withdrawn !== undefined)).toBe(false);
    });

    it('reads the lists strictly: another key, a bad hash or a withdrawn pin is refused', () => {
        const entry = KNOWN_PLUGINS[0];
        if (!entry) throw new Error('no index entry');
        const parse = (withdrawn: unknown) =>
            KnownEntrySchema.safeParse({ ...entry, withdrawn }).success;
        expect(parse(WITHDRAWN)).toBe(true);
        expect(parse({ ...WITHDRAWN, url: 'https://evil.example/' })).toBe(false);
        expect(parse({ versions: [], sha256: ['nope'] })).toBe(false);
        expect(parse({ versions: ['x'], sha256: [] })).toBe(false);
        expect(parse({ versions: [entry.version], sha256: [] })).toBe(false);
        expect(parse({ versions: [], sha256: [entry.sha256] })).toBe(false);
    });
});
