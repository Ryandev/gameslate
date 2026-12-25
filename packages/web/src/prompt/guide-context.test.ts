import type { Catalogue, GameManifest, MapLandmark } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { guideContext, type GuideContextDeps } from './guide-context.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';

const catalogue: Catalogue = {
    items: [
        { id: 'slingshot', label: 'Fairy Slingshot', icon: 'slingshot' },
        { id: 'nuts', label: 'Deku Nuts' },
    ],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
};

const chest = pin('chest_1');
const deps = (over: Partial<GuideContextDeps> = {}): GuideContextDeps => ({
    catalogue,
    gameId: 'oot',
    localIcons: new Set(['slingshot']),
    imageExt: 'webp',
    gameState: state({ locationId: 'deku_tree' }),
    locMap: { layers: [{ id: 'f1', label: 'F1', landmarks: [chest] }] } as never,
    locationNames: { deku_tree: { name: 'Inside the Deku Tree' } },
    routeTo: () => undefined,
    ask: () => undefined,
    ...over,
});

describe('guideContext', () => {
    it.each<[string, Partial<GuideContextDeps>, string, string | null]>([
        [
            'an item whose icon was extracted',
            {},
            'slingshot',
            '/local-assets/oot/icons/slingshot.webp',
        ],
        ['an item the player has no icon for', { localIcons: new Set() }, 'slingshot', null],
        ['an item with no icon at all', {}, 'nuts', null],
        ['no game', { gameId: null }, 'slingshot', null],
        [
            'ITEMS-47: a game whose pictures are PNG',
            { imageExt: 'png' },
            'slingshot',
            '/local-assets/oot/icons/slingshot.png',
        ],
    ])('iconFor: %s', (_, over, itemId, want) => {
        expect(guideContext(deps(over)).iconFor(itemId)).toBe(want);
    });

    it.each<[string, Partial<GuideContextDeps>, string | null]>([
        [
            'an icon the player has',
            { localIcons: new Set(['gs_token']) },
            '/local-assets/oot/icons/gs_token.webp',
        ],
        ['an icon not extracted', {}, null],
        ['no game', { gameId: null, localIcons: new Set(['gs_token']) }, null],
    ])('QUEST-08: iconSrc: %s', (_, over, want) => {
        expect(guideContext(deps(over)).iconSrc('gs_token')).toBe(want);
    });

    it('itemLabel falls back to the id for an item the catalogue lacks', () => {
        const g = guideContext(deps());
        expect([g.itemLabel('slingshot'), g.itemLabel('bow')]).toEqual(['Fairy Slingshot', 'bow']);
    });

    it.each<[string, Partial<GuideContextDeps>, string | undefined, MapLandmark | null]>([
        ['on this map', {}, 'deku_tree', chest],
        ['no location named: looked up on this map', {}, undefined, chest],
        ['in another area', {}, 'kokiri_forest', null],
        ['no map built', { locMap: undefined }, 'deku_tree', null],
    ])('pinHere: %s', (_, over, locationId, want) => {
        expect(guideContext(deps(over)).pinHere('chest_1', locationId)).toBe(want);
    });

    it('knows where the player is', () => {
        const g = guideContext(deps());
        expect([g.isHere('deku_tree'), g.isHere('kokiri_forest')]).toEqual([true, false]);
    });

    it('names a location from the manifest', () => {
        expect(guideContext(deps()).locationName('deku_tree')).toBe('Inside the Deku Tree');
    });

    describe('ITEMS-75, ITEMS-76: a pin on another area the player may open', () => {
        const lab = pin('lab_chest');
        const shown: [string, MapLandmark][] = [];
        const elsewhere = (over: Partial<GuideContextDeps> = {}) =>
            guideContext(
                deps({
                    locationNames: {
                        deku_tree: { name: 'Inside the Deku Tree' },
                        lab: { name: 'Alchemy Laboratory', map: oneLayerMap([lab]) },
                        crypt: { name: 'Crypt' },
                    },
                    showInArea: (id, lm) => shown.push([id, lm]),
                    ...over,
                }),
            );

        it('hands back the opener of that area on its pin', () => {
            shown.length = 0;
            elsewhere().otherArea?.('lab_chest', 'lab')?.();
            expect(shown).toEqual([['lab', lab]]);
        });

        it.each<[string, Partial<GuideContextDeps>, string, string]>([
            ['the area the player is in', {}, 'deku_tree', 'lab_chest'],
            ['an area with no map built', {}, 'crypt', 'lab_chest'],
            ['an area with no pin of that id', {}, 'lab', 'other_pin'],
            ['an unknown area', {}, 'nowhere', 'lab_chest'],
            ['no way to open an area', { showInArea: undefined }, 'lab', 'lab_chest'],
        ])('none for %s', (_, over, locationId, pinId) => {
            expect(elsewhere(over).otherArea?.(pinId, locationId) ?? null).toBeNull();
        });

        it('SPOILERS-12: none for an area the setting keeps back, one once visited or at "Everything"', () => {
            const manifest: GameManifest = {
                schemaVersion: 1,
                gameId: 'g',
                requiresStateSchema: 2,
                title: 'G',
                capabilities: ['location'],
                locations: { lab: { name: 'Alchemy Laboratory' } },
                items: {},
            };
            const at = (level: 'found' | 'all', visited: string[]) =>
                elsewhere({
                    spoilers: scopeAt(level, {
                        state: state({ locationId: 'deku_tree' }),
                        manifest,
                        visited,
                    }),
                }).otherArea?.('lab_chest', 'lab') ?? null;
            expect(at('found', [])).toBeNull();
            expect(at('found', ['lab'])).not.toBeNull();
            expect(at('all', [])).not.toBeNull();
        });
    });
});
