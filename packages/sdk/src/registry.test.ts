import { describe, expect, it } from 'vitest';
import type { GameManifest, LocalManifest } from './registry.js';
import { effectiveLandmarkKind, mergeLocalManifest, resolveLayerSvgUrl } from './registry.js';

const layer = {
    id: 'e1m1',
    name: 'E1M1',
    priority: 1,
    rooms: [],
    svg: 'maps/e1m1.svg',
    affine: [1, 0, 0, 0, -1, 0] as [number, number, number, number, number, number],
    headingOffsetDeg: 90,
    headingSign: -1 as const,
    landmarks: [1, 2, 3].map(i => ({
        id: `c${i}`,
        label: 'Corner',
        world: [i, 0, i] as [number, number, number],
    })),
};

const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 1,
    title: 'G',
    capabilities: [],
    locations: { e1m1: { name: 'Hangar', act: 'Episode 1' }, e1m2: { name: 'Plant' } },
    items: {},
};

describe('mergeLocalManifest', () => {
    const local: LocalManifest = {
        schemaVersion: 1,
        locations: {
            e1m1: {
                name: 'E1M1',
                map: { viewBox: [1000, 800], hysteresisMs: 500, layers: [layer] },
            },
        },
    };
    const merged = mergeLocalManifest(manifest, local, '/local-assets/g/');

    it('adds the local map and points its svg at local assets', () => {
        expect(merged.locations.e1m1?.map?.layers[0]?.svg).toBe('/local-assets/g/maps/e1m1.svg');
        expect(merged.locations.e1m1?.act).toBe('Episode 1');
    });

    it('leaves registry-only locations alone', () => {
        expect(merged.locations.e1m2).toEqual({ name: 'Plant' });
    });
});

describe('resolveLayerSvgUrl', () => {
    it.each([
        ['games/pd/maps/a.svg', '/registry/games/pd/maps/a.svg'],
        ['/local-assets/g/maps/e1m1.svg', '/local-assets/g/maps/e1m1.svg'],
        ['https://x/y.svg', 'https://x/y.svg'],
    ])('%s', (svg, url) => expect(resolveLayerSvgUrl('/registry/', svg)).toBe(url));
});

describe('effectiveLandmarkKind', () => {
    it.each([
        ['an explicit kind, over the ref_ prefix', { id: 'ref_a', kind: 'npc' as const }, 'npc'],
        ['a ref_ id, over an objective', { id: 'ref_a', requiresObjective: 'o' }, 'calibration'],
        [
            'a pin waiting on an objective',
            { id: 'a', requiresObjective: 'o', spoilerFree: true },
            'objective',
        ],
        ['a spoiler-free pin', { id: 'a', spoilerFree: true }, 'entry'],
        ['a plain pin', { id: 'a' }, 'poi'],
    ])('%s', (_name, pin, kind) => expect(effectiveLandmarkKind(pin)).toBe(kind));
});
