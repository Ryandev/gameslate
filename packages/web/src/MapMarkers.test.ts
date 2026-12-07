import { describe, expect, it } from 'vitest';
import type { GameState, MapLandmark, PinCategory, PinRule } from '@gameslate/sdk';
import { layoutLandmarks, pinTokenUrl, type LocalPinArt } from './MapMarkers.js';

const rules: PinRule[] = [{ id: 'icon_owl', match: { label: 'Owl Statue' }, icon: 'owl_statue' }];
const art = (over: Partial<LocalPinArt> = {}): LocalPinArt => ({
    gameId: 'g',
    actors: new Set(['deku_baba']),
    icons: new Set(['owl_statue']),
    gameState: {} as GameState,
    pinRules: rules,
    ...over,
});

describe('pinTokenUrl', () => {
    it("prefers the actor's model render, then the pack's icon", () => {
        expect(pinTokenUrl(art(), { id: 'e1', kind: 'enemy', label: 'Deku Baba' })).toBe(
            '/local-assets/g/actors/deku_baba.webp',
        );
        expect(pinTokenUrl(art(), { id: 'o1', kind: 'poi', label: 'Owl Statue' })).toBe(
            '/local-assets/g/icons/owl_statue.webp',
        );
    });

    it('has none without extracted art, a game, or state for icon rules', () => {
        const owl = { id: 'o1', kind: 'poi', label: 'Owl Statue' };
        expect(pinTokenUrl(art({ icons: new Set() }), owl)).toBeNull();
        expect(pinTokenUrl(art({ gameId: null }), owl)).toBeNull();
        expect(pinTokenUrl(art({ gameState: null }), owl)).toBeNull();
    });
});

describe('layoutLandmarks (#12)', () => {
    const layer = {
        id: 'f',
        name: 'F',
        priority: 0,
        rooms: [],
        svg: '',
        affine: [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number],
        headingOffsetDeg: 0,
        headingSign: 1 as const,
        landmarks: [],
    };
    const view = { layer, vbW: 1000, vbH: 1000, angles: { yawDeg: 0, pitchDeg: 90 }, pivotY: 0 };
    const at = (id: string, x: number, extra: Partial<MapLandmark> = {}): MapLandmark => ({
        id,
        label: id,
        world: [x, 0, 0],
        ...extra,
    });
    const categories: PinCategory[] = [
        { id: 'keys', label: 'Keys', shownByDefault: true, icon: 'key' },
        { id: 'ammo', label: 'Ammo', shownByDefault: true, icon: 'ammo' },
    ];
    const pins = [
        at('ammo1', 100, { category: 'ammo' }),
        at('key', 101, { category: 'keys' }),
        at('ammo2', 102, { category: 'ammo' }),
        at('ammo3', 103, { category: 'ammo' }),
        at('far', 600, { category: 'ammo' }),
    ];
    const layout = (grouping: { radius: number } | null, spotlit = '') =>
        layoutLandmarks({
            landmarks: pins,
            view,
            categories,
            isSpotlit: lm => lm.id === spotlit,
            grouping,
        });

    it('groups nearby ordinary pins but never a key, and draws the key last', () => {
        const { singles, clusters } = layout({ radius: 20 });
        expect(clusters.map(c => c.ids)).toEqual([['ammo1', 'ammo2', 'ammo3']]);
        expect(singles.map(p => p.id)).toEqual(['far', 'key']);
    });

    it('keeps a spotlit pin out of any group', () => {
        expect(layout({ radius: 20 }, 'ammo2').clusters).toEqual([]);
    });

    it('draws every pin on its own when zoomed in, priority pins on top', () => {
        const { singles, clusters } = layout(null);
        expect(clusters).toEqual([]);
        expect(singles.map(p => p.id)).toEqual(['ammo1', 'ammo2', 'ammo3', 'far', 'key']);
    });
});
