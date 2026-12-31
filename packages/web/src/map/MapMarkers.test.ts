import { describe, expect, it } from 'vitest';
import {
    guardNotNull,
    type GameState,
    type MapLandmark,
    type PinCategory,
    type PinRule,
} from '@mabelguide/sdk';
import { layoutLandmarks } from './MapMarkers.js';
import { localPinArt, pinTokenUrl, type LocalPinArt } from './pin-token.js';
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

describe('pinTokenUrl, the picture an entry gives (MAP-632)', () => {
    const notes = {
        geemer: { tip: 'a', picture: 'enemy-geemer' },
        kraid: { tip: 'b', picture: 'enemy-kraid' },
        slogra: { tip: 'c', picture: 'enemy-slogra' },
        gaibon: { tip: 'd', picture: 'enemy-gaibon' },
        unbuilt: { tip: 'e', picture: 'enemy-unbuilt' },
        plain: { tip: 'f' },
    };
    const built = art({
        actors: new Set(['enemy-geemer', 'enemy-kraid', 'enemy-slogra', 'enemy-gaibon']),
        actorNotes: notes,
        pinRules: [{ id: 'skull', match: { label: 'Kraid' }, icon: 'owl_statue' }],
    });
    const geemer = { id: 'e1', kind: 'enemy', label: 'Geemer' };
    const fight = (label: string) => ({ id: 'b', kind: 'poi', label, category: 'bosses' });
    const url = (name: string) => `/local-assets/g/actors/${name}.webp`;

    it('MAP-632: an enemy or person is drawn with the picture of its entry, named or by its label', () => {
        expect(pinTokenUrl(built, { ...geemer, label: 'A crawler', notes: 'geemer' })).toBe(
            url('enemy-geemer'),
        );
        expect(pinTokenUrl(built, geemer)).toBe(url('enemy-geemer'));
        expect(pinTokenUrl(built, { ...geemer, kind: 'npc' })).toBe(url('enemy-geemer'));
    });
    it("MAP-632: a picture kept under the entry's own key still comes first", () => {
        const both = art({ ...built, actors: new Set(['geemer', 'enemy-geemer']) });
        expect(pinTokenUrl(both, geemer)).toBe(url('geemer'));
    });
    it("MAP-632: a boss's pin has the picture of the one entry its name holds, before the pack's icon", () => {
        expect(pinTokenUrl(built, fight('Kraid'))).toBe(url('enemy-kraid'));
        expect(pinTokenUrl(built, fight('Kraid of the deep'))).toBe(url('enemy-kraid'));
    });
    it("MAP-632: a pin of two bosses, and one of no boss's category, get no entry's picture", () => {
        expect(pinTokenUrl(built, fight('Slogra and Gaibon'))).toBeNull();
        expect(pinTokenUrl(built, { ...fight('Slogra'), category: 'chests' })).toBeNull();
    });
    it('MAP-632: a picture not built, or an entry with none, is never a broken image', () => {
        expect(pinTokenUrl(built, { ...geemer, label: 'Unbuilt' })).toBeNull();
        expect(pinTokenUrl(built, { ...geemer, label: 'Plain' })).toBeNull();
    });
    it('MAP-632: an enemy the game calls "?" gives nothing away, though it names its entry', () => {
        expect(pinTokenUrl(built, { ...geemer, label: '?', notes: 'geemer' })).toBeNull();
        /* nor the pack's icon, by a rule that asks for no name */
        const byKind = art({
            pinRules: [{ id: 'k', match: { kind: 'enemy' }, icon: 'owl_statue' }],
        });
        expect(pinTokenUrl(byKind, geemer)).toBe('/local-assets/g/icons/owl_statue.webp');
        expect(pinTokenUrl(byKind, { ...geemer, label: '?' })).toBeNull();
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
            art: { activeObjectives: [] },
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
                art: { activeObjectives: [] },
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
                art: { activeObjectives: [] },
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

    describe('MAP-514: numbered pins', () => {
        const radius = 40; /* one viewBox unit is one pixel */
        /* x across, z down */
        const flat = {
            ...view,
            layer: { ...layer, affine: [1, 0, 0, 0, 1, 0] as typeof layer.affine },
        };
        const objectives = [1, 2].map(n => ({ id: `o${n}`, label: `Secret ${n} of 2` }));
        const spot = (id: string, x: number, z: number, extra: Partial<MapLandmark> = {}) =>
            at(id, x, { world: [x, 0, z], ...extra });
        const one = (x: number, z: number, extra: Partial<MapLandmark> = {}) =>
            spot('one', x, z, { kind: 'objective', requiresObjective: 'o1', ...extra });
        const lay = (landmarks: MapLandmark[], spotlit = '') =>
            layoutLandmarks({
                landmarks,
                view: flat,
                categories,
                isSpotlit: lm => lm.id === spotlit,
                grouping: { radius },
                art: { activeObjectives: objectives },
            });
        const two = spot('two', 200, 200, { kind: 'exit', requiresObjective: 'o2' });

        it('parts a square from the number on a door, not from the door', () => {
            /* over the door's number, though 14 px from the door's centre */
            const near = lay([one(190, 190), two]).drawnAt;
            const a = near.get('one');
            const b = near.get('two');
            guardNotNull(a, 'the square stayed');
            guardNotNull(b, 'the door stayed');
            expect(Math.max(Math.abs(a.u - (b.u - 10)), Math.abs(a.v - (b.v - 10)))).toBeCloseTo(
                24,
            );
            /* on the door's far side, its number is a square's width away already */
            expect(lay([one(215, 208), two]).drawnAt.size).toBe(0);
        });

        it('leaves a pin the spotlight or a route marks on its own point', () => {
            expect([...lay([one(190, 190), two], 'two').drawnAt.keys()]).toEqual(['one']);
            expect([...lay([one(190, 190), two], 'one').drawnAt.keys()]).toEqual(['two']);
        });

        /* a way out moved by a spotlit square, and a group near its door or near its number */
        it.each([
            ['door', 180, [240, 204], { u: 214, v: 200 }],
            ['number', 200, [150, 182], { u: 176, v: 190 }],
        ] as const)(
            "draws a group's bubble clear of where the %s is drawn",
            (_what, squareX, [groupX, groupZ], drawn) => {
                const ammo = [0, 1, 2].map(i =>
                    spot(`a${i}`, groupX, groupZ, { category: 'ammo' }),
                );
                const { clusters, drawnAt } = lay([one(squareX, 190), two, ...ammo], 'one');
                expect(drawnAt.has('two')).toBe(true);
                const [bubble] = clusters;
                guardNotNull(bubble, 'no group');
                const from = (p: { u: number; v: number }) =>
                    Math.hypot(p.u - drawn.u, p.v - drawn.v);
                expect(from(bubble)).toBeLessThan(30);
                expect(from(bubble.drawn)).toBeGreaterThanOrEqual(30 - 1e-9);
            },
        );
    });
});
