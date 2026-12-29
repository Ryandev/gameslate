import { PluginManifestSchema } from '@gameslate/sdk';
import type { GamePlugin } from '@gameslate/sources';
import { describe, expect, it } from 'vitest';
import { pluginPermissions } from '@gameslate/sdk';
import { headerOnlyGames, permissionContextFor, pinnedSources } from './build-pins.js';

const sha = 'a'.repeat(64);
const manifest = (sdkApi: number, builds?: unknown[]) =>
    PluginManifestSchema.parse({
        id: 'p',
        name: 'P',
        version: '1.0.0',
        sdkApi,
        code: { file: 'live.js', sha256: sha },
        games: [{ id: 'g', title: 'Game', ...(builds ? { builds } : {}) }],
    });
const source = (gameId = 'g'): GamePlugin => ({
    gameId,
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: new Map([['NTST.2', { region: 'us' }]]),
    executableHints: [],
    createSession: () => null,
});

describe('pinnedSources', () => {
    it('SETTINGS-48: gives each source the pins its game lists, keeping the source itself', () => {
        const sha1 = 'b'.repeat(40);
        const [pinned] = pinnedSources(
            manifest(5, [{ id: 'NTST.2', name: 'TEST', kind: 'image', sha1 }]),
            [source()],
        );
        expect(pinned?.pins).toEqual(new Map([['NTST.2', { kind: 'image', sha1s: [sha1] }]]));
        expect(pinned?.supportedBuildIds.has('NTST.2')).toBe(true);
        expect(pinned?.gameId).toBe('g');
    });

    it('SETTINGS-47: throws for a source whose game lists no builds, which loading refuses first', () => {
        expect(() => pinnedSources(manifest(5), [source()])).toThrow(
            "p's manifest lists no builds for g",
        );
        expect(() => pinnedSources(manifest(5, []), [source('other')])).toThrow(/for other/);
    });
});

describe('headerOnlyGames', () => {
    const n64Like = [{ ownsBuildId: (id: string) => id.includes('.') }];
    it('SETTINGS-50: names the contract-4 games whose builds a platform owns, and none at contract 5', () => {
        expect(headerOnlyGames(manifest(4, [{ id: 'NTST.2', name: 'T' }]), n64Like)).toEqual([
            'Game',
        ]);
        expect(headerOnlyGames(manifest(4, [{ id: 'abc', name: 'g.elf' }]), n64Like)).toEqual([]);
        expect(
            headerOnlyGames(
                manifest(5, [{ id: 'NTST.2', name: 'T', kind: 'image', sha1: 'c'.repeat(40) }]),
                n64Like,
            ),
        ).toEqual([]);
    });
});

describe('permissionContextFor', () => {
    const exe = [{ id: 'a'.repeat(32), name: 'game.exe', kind: 'program' as const }];
    const label = (windows: boolean) =>
        pluginPermissions(
            manifest(5, exe),
            permissionContextFor(() => windows),
        )[0]?.label;

    it('SETTINGS-173: the PC the daemon runs on picks the words of a .exe, on both systems', () => {
        expect(label(true)).toMatch(/when you start it, and GameSlate asks$/);
        expect(label(false)).toMatch(/when you launch it through GameSlate$/);
    });
});
