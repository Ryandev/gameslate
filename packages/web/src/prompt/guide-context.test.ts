import type { Catalogue, MapLandmark } from '@mabelguide/sdk';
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
    scope: scopeAt('left'),
    manualDoneForGame: undefined,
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

    it.each([
        ['one it shows is built', 'slingshot', true],
        ['nothing it shows is built, nor its place', 'nuts', false],
    ])('SPOILERS-59: hasStepArt says whether a step has a picture: %s', (_, item, want) => {
        const step = { id: 's', title: 'S', text: 'S', shows: [{ item }] };
        expect(guideContext(deps({ locMap: undefined })).hasStepArt?.(step, 'crypt')).toBe(want);
    });

    it('MISSIONS-61: an icon’s items are those whose own picture it is', () => {
        const g = guideContext(deps());
        expect(g.itemsWithIcon?.('slingshot')).toEqual(['slingshot']);
        expect(g.itemsWithIcon?.('gs_token')).toEqual([]);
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

    describe('MAP-381, MAP-382: a pin its pack hides is not "here"', () => {
        const night = pin('night_npc', { kind: 'npc', hiddenWhen: { flag: 'day' } });
        const withNpc = (flags: Record<string, boolean>): GuideContextDeps =>
            deps({
                gameState: state({ locationId: 'deku_tree', flags }),
                locMap: { layers: [{ id: 'f1', label: 'F1', landmarks: [chest, night] }] } as never,
            });

        it('MAP-381: names nothing while its hiddenWhen holds', () => {
            const g = guideContext(withNpc({ day: true }));
            expect(g.pinHere('night_npc', 'deku_tree')).toBeNull();
            expect(g.pinHere('night_npc', undefined)).toBeNull();
        });

        it('MAP-382: names it while its hiddenWhen does not hold, and others as before', () => {
            expect(guideContext(withNpc({ day: false })).pinHere('night_npc', 'deku_tree')).toBe(
                night,
            );
            expect(guideContext(withNpc({ day: true })).pinHere('chest_1', 'deku_tree')).toBe(
                chest,
            );
        });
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
        const shown: [string, MapLandmark, string][] = [];
        const elsewhere = (over: Partial<GuideContextDeps> = {}) =>
            guideContext(
                deps({
                    locationNames: {
                        deku_tree: { name: 'Inside the Deku Tree' },
                        lab: { name: 'Alchemy Laboratory', map: oneLayerMap([lab]) },
                        crypt: { name: 'Crypt' },
                    },
                    showInArea: (id, lm, layerId) => shown.push([id, lm, layerId]),
                    ...over,
                }),
            );

        it('ITEMS-75: hands back the opener of that area, on the floor that holds its pin, whether or not the player has been there', () => {
            shown.length = 0;
            elsewhere().otherArea?.('lab_chest', 'lab')?.();
            expect(shown).toEqual([['lab', lab, 'f1']]);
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

        it.each([
            [true, false],
            [false, true],
        ])(
            'ITEMS-75, MAP-381: hiddenWhen reading %s, the pin there is opened: %s',
            (day, isOpened) => {
                const night = pin('night_npc', { kind: 'npc', hiddenWhen: { flag: 'day' } });
                const g = elsewhere({
                    gameState: state({ locationId: 'deku_tree', flags: { day } }),
                    locationNames: { lab: { name: 'Lab', map: oneLayerMap([night]) } },
                });
                expect(typeof g.otherArea?.('night_npc', 'lab') === 'function').toBe(isOpened);
            },
        );
    });
});
