import { describe, expect, it } from 'vitest';
import type { PinCategory } from '../catalogue/pin-categories-schema.js';
import type { Catalogue } from '../catalogue/catalogue-schema.js';
import {
    declaredPinCategories,
    undeclaredPinCategories,
    type DeclaredPinCategories,
} from './pin-categories.js';
import type { GameManifest } from '../registry-schema.js';

const pin = (id: string, category?: string) => ({
    id,
    label: id.toUpperCase(),
    world: [0, 0, 0] as [number, number, number],
    ...(category === undefined ? {} : { category }),
});

function locations(...pins: ReturnType<typeof pin>[]): GameManifest['locations'] {
    return {
        room: {
            name: 'Room',
            map: {
                viewBox: [10, 10],
                hysteresisMs: 0,
                layers: [
                    {
                        id: 'floor',
                        name: 'Floor',
                        priority: 0,
                        rooms: [],
                        svg: 'maps/room.svg',
                        affine: [1, 0, 0, 0, 1, 0],
                        headingOffsetDeg: 0,
                        headingSign: 1,
                        landmarks: pins,
                    },
                ],
            },
        },
        /* a location without a map has no pins to check */
        menu: { name: 'Menu' },
    };
}

const KEYS: PinCategory[] = [{ id: 'keys', label: 'Keys', shownByDefault: true }];

describe('undeclaredPinCategories', () => {
    it.each<[string, ReturnType<typeof pin>[], DeclaredPinCategories, string[]]>([
        ['a declared category', [pin('a', 'keys'), pin('b', 'keys')], KEYS, []],
        ['pins with no category', [pin('a'), pin('b')], KEYS, []],
        ['no category, and a pack declaring none', [pin('a')], [], []],
        ['no category, and no pack', [pin('a')], 'no pack', []],
        [
            'an undeclared category, once per category with its count and first pin',
            [pin('a', 'keys'), pin('b', 'secrets'), pin('c', 'secrets'), pin('d', 'doors')],
            KEYS,
            [
                'g: 2 pins in category "secrets", which the pack\'s catalogue.pinCategories doesn\'t declare, so the player can\'t hide them (first: "B" (b) in room/floor)',
                'g: 1 pin in category "doors", which the pack\'s catalogue.pinCategories doesn\'t declare, so the player can\'t hide them (first: "D" (d) in room/floor)',
            ],
        ],
        [
            'a category, and no pack for the game',
            [pin('a', 'keys')],
            'no pack',
            [
                'g: 1 pin in category "keys", but no loaded pack is for this game to declare it, so the player can\'t hide them (first: "A" (a) in room/floor)',
            ],
        ],
        [
            'a category, and a pack declaring none',
            [pin('a', 'keys')],
            [],
            [expect.stringContaining('category "keys", which the pack')],
        ],
    ])('%s', (_, pins, declared, expected) => {
        expect(undeclaredPinCategories('g', locations(...pins), declared)).toEqual(expected);
    });
});

describe('declaredPinCategories', () => {
    const pack = (id: string, pinCategories?: PinCategory[]) => ({
        id,
        catalogue: { pinCategories } as Catalogue,
    });
    it.each<[string, ReturnType<typeof pack>[], DeclaredPinCategories]>([
        ["the game's pack's", [pack('h'), pack('g', KEYS)], KEYS],
        ['none, for a pack without pinCategories', [pack('g')], []],
        ['no pack, when none is for the game', [pack('h', KEYS)], 'no pack'],
    ])('is %s', (_, packs, expected) => {
        expect(declaredPinCategories(packs, 'g')).toEqual(expected);
    });
});
