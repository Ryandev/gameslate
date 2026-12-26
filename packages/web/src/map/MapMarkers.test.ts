import { describe, expect, it } from 'vitest';
import type { GameState, MapLandmark, PinCategory, PinRule } from '@gameslate/sdk';
import { layoutLandmarks, localPinArt, pinTokenUrl, type LocalPinArt } from './MapMarkers.js';
import { projectWorldToMap3D } from './map-projection.js';

const rules: PinRule[] = [{ id: 'icon_owl', match: { label: 'Owl Statue' }, icon: 'owl_statue' }];
const art = (over: Partial<LocalPinArt> = {}): LocalPinArt => ({
    gameId: 'g',
    actors: new Set(['deku_baba']),
    icons: new Set(['owl_statue']),
    imageExt: 'webp',
    gameState: {} as GameState,
    pinRules: rules,
    activeObjectives: [],
    actorNotes: null,
    ...over,
});

describe('pinTokenUrl, an actor naming its own entry (MAP-457)', () => {
    const notes = { axe_knight: { tip: 'a' }, axe_knight_2: { tip: 'b' } };
    const two = art({
        actors: new Set(['axe_knight', 'axe_knight_2']),
        actorNotes: notes,
    });
    const knight = { id: 'e1', kind: 'enemy', label: 'Axe Knight' };
    it('MAP-457: two of one name each draw the picture of the entry they name', () => {
        expect(pinTokenUrl(two, { ...knight, notes: 'axe_knight_2' })).toBe(
            '/local-assets/g/actors/axe_knight_2.webp',
        );
        expect(pinTokenUrl(two, knight)).toBe('/local-assets/g/actors/axe_knight.webp');
    });
    it('MAP-457: a key the file lacks, or the file missing, falls back to the name', () => {
        expect(pinTokenUrl(two, { ...knight, notes: 'no_such_key' })).toBe(
            '/local-assets/g/actors/axe_knight.webp',
        );
        expect(
            pinTokenUrl(art({ ...two, actorNotes: null }), { ...knight, notes: 'axe_knight_2' }),
        ).toBe('/local-assets/g/actors/axe_knight.webp');
    });
    it('MAP-457: a notes on a pin that is not an enemy or NPC is ignored', () => {
        const poi = { id: 'o1', kind: 'poi', label: 'Axe Knight', notes: 'axe_knight_2' };
        expect(pinTokenUrl(two, poi)).toBe('/local-assets/g/actors/axe_knight.webp');
    });
    it('MAP-457: __proto__ and the like are no key of the file', () => {
        expect(pinTokenUrl(two, { ...knight, notes: '__proto__' })).toBe(
            '/local-assets/g/actors/axe_knight.webp',
        );
    });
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

    it("ITEMS-47: names both in the game's own image format", () => {
        const png = art({ imageExt: 'png' });
        expect(pinTokenUrl(png, { id: 'e1', kind: 'enemy', label: 'Deku Baba' })).toBe(
            '/local-assets/g/actors/deku_baba.png',
        );
        expect(pinTokenUrl(png, { id: 'o1', kind: 'poi', label: 'Owl Statue' })).toBe(
            '/local-assets/g/icons/owl_statue.png',
        );
    });

    it("ITEMS-47: the map panel's pins take the panel's image format", () => {
        const fromPanel = localPinArt(
            {
                gameId: 'g',
                localActors: new Set(['deku_baba']),
                localIcons: new Set(),
                localImageExt: 'png',
                pinRules: rules,
                activeObjectives: [],
                actorNotes: null,
            },
            null,
        );
        expect(pinTokenUrl(fromPanel, { id: 'e1', kind: 'enemy', label: 'Deku Baba' })).toBe(
            '/local-assets/g/actors/deku_baba.png',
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

    /* review fix (ui-polish-notes item 1): E1M1's bubbles covered the secrets beside them */
    it("draws a group's bubble off a key, and keeps its centroid for a tap", () => {
        const radius = 20;
        const [cluster] = layout({ radius }).clusters;
        const key = projectWorldToMap3D(view, { x: 101, y: 0, z: 0, headingDeg: 0 });
        const from = (p: { u: number; v: number }) => Math.hypot(p.u - key.u, p.v - key.v);
        if (!cluster) throw new Error('the three ammo pins should group');
        expect(from(cluster)).toBeLessThan(radius * 0.75);
        expect(from(cluster.drawn)).toBeGreaterThanOrEqual(radius * 0.75);
    });

    it('keeps a spotlit pin out of any group', () => {
        expect(layout({ radius: 20 }, 'ammo2').clusters).toEqual([]);
    });

    it('MAP-390: keeps the pin NEXT names out of every group, at any radius, drawn on top', () => {
        const next = (grouping: { radius: number }) =>
            layoutLandmarks({
                landmarks: pins,
                view,
                categories,
                isSpotlit: () => false,
                grouping,
                nextId: 'ammo2',
            });
        for (const radius of [20, 60, 300]) {
            const { singles, clusters } = next({ radius });
            expect(clusters.flatMap(c => c.ids)).not.toContain('ammo2');
            expect(singles.map(p => p.id)).toContain('ammo2');
        }
        expect(layout({ radius: 20 }).clusters.flatMap(c => c.ids)).toContain('ammo2');
        expect(next({ radius: 20 }).singles.at(-1)?.id).toBe('ammo2');
    });

    it('MAP-442: keeps a goal pin NEXT names out of every group, drawn on top, and groups it otherwise', () => {
        const goal = { locationId: 'keep', pinId: 'gate' };
        const marked = [...pins, at('mark', 104, { category: 'ammo', goal })];
        const lay = (nextGoal: typeof goal | null, grouping = { radius: 20 }) =>
            layoutLandmarks({
                landmarks: marked,
                view,
                categories,
                isSpotlit: () => false,
                grouping,
                nextGoal,
            });
        for (const radius of [20, 60, 300]) {
            const { singles, clusters } = lay(goal, { radius });
            expect(clusters.flatMap(c => c.ids)).not.toContain('mark');
            expect(singles.at(-1)?.id).toBe('mark');
        }
        expect(lay(null).clusters.flatMap(c => c.ids)).toContain('mark');
    });

    it('draws every pin on its own when zoomed in, priority pins on top', () => {
        const { singles, clusters } = layout(null);
        expect(clusters).toEqual([]);
        expect(singles.map(p => p.id)).toEqual(['ammo1', 'ammo2', 'ammo3', 'far', 'key']);
    });
});
