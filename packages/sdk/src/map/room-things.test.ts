import { describe, expect, it } from 'vitest';
import { checkCatalogue, type Catalogue } from '../catalogue/catalogue-schema.js';
import { RoomThingKindSchema, RoomThingSchema } from './room-things-schema.js';

const kind = { id: 'floor_switch', name: 'Floor switch', reference: 'stomp' };
const thing = { id: 'sw_1', kind: 'floor_switch', room: 8, world: [1, 2, 3] };

const catalogue = (roomThings: Catalogue['roomThings']): Catalogue => ({
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    chips: [],
    pinRules: [],
    roomThings,
    reference: [{ id: 'moves', title: 'Moves', entries: [{ id: 'stomp', title: 'Stomp' }] }],
});

describe('CHAT-20: the things to use in a room', () => {
    it('CHAT-20: a kind has its words, and a placed thing none of its own', () => {
        expect(RoomThingKindSchema.safeParse(kind).success).toBe(true);
        expect(RoomThingSchema.safeParse(thing).success).toBe(true);
        for (const words of ['name', 'label', 'does', 'note'])
            expect(RoomThingSchema.safeParse({ ...thing, [words]: 'x' }).success).toBe(false);
    });

    it('CHAT-20: a door says what bars it and what moves that, by id', () => {
        const barred = { ...thing, barredBy: [{ thing: 'b1', until: ['sw_1'] }] };
        expect(RoomThingSchema.safeParse(barred).success).toBe(true);
        const worded = { ...thing, barredBy: [{ thing: 'b1', says: 'x' }] };
        expect(RoomThingSchema.safeParse(worded).success).toBe(false);
    });

    it('CHAT-20: a kind twice, or one naming no Ref entry, is a catalogue problem', () => {
        expect(checkCatalogue(catalogue([kind]))).toEqual([]);
        expect(checkCatalogue(catalogue([kind, kind])).join()).toContain('floor_switch');
        expect(checkCatalogue(catalogue([{ ...kind, reference: 'gone' }])).join()).toContain(
            'gone',
        );
    });
});
