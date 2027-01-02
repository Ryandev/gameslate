import type { Catalogue, ReferenceEntry } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import plugin from './live.js';

/*
 * A card that says what a held thing does can name another thing the player hasn't met: Hollow Knight's
 * Delicate Flower named the dreamgate, and the Godtuner the dream nail, while the pack's own test looked
 * for places and people only (2027-01-02). This reads every word of an item's card, and fails on the
 * title of another item whose name is held back (`revealWhen` on the item or on its own card) unless the
 * card opens under that same gate. A card that names one on purpose stands on the list below, each with
 * its reason: "the flower is only found where the gate is open" is a reason, "fine" is not.
 */

/* by pack id: `<card id> names <item id>` and why it may */
const NAMES_ON_PURPOSE: Record<string, Record<string, string>> = {};

/* what a card's words are not: its ids, pictures, conditions and the like */
const NOT_WORDS = new Set([
    'id',
    'item',
    'icon',
    'pinId',
    'locationId',
    'pad',
    'revealWhen',
    'when',
    'done',
    'filters',
    'badge',
    'kind',
    'buttons',
    'needs',
    'pins',
    'title',
]);
const MIN_TITLE_LETTERS = 4;

const wordsOf = (value: unknown, found: string[] = []): string[] => {
    if (typeof value === 'string') found.push(value);
    else if (Array.isArray(value)) for (const one of value) wordsOf(one, found);
    else if (typeof value === 'object' && value !== null)
        for (const [key, inside] of Object.entries(value))
            if (!NOT_WORDS.has(key)) wordsOf(inside, found);
    return found;
};
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const gateOf = (condition: unknown) => (condition === undefined ? null : JSON.stringify(condition));

/** `<card id> names <item id>` for each card that names a held-back item it doesn't open with. */
export function cardNames(catalogue: Catalogue): string[] {
    const sections = [
        ...catalogue.reference,
        ...(catalogue.itemGuide?.length ? [{ id: 'itemGuide', entries: catalogue.itemGuide }] : []),
    ];
    const cards: ReferenceEntry[] = sections.flatMap(s => s.entries).filter(e => e.item);
    const items = new Map(catalogue.items.map(item => [item.id, item]));
    const held = (id: string): string | null => {
        const own = gateOf(items.get(id)?.revealWhen);
        return own ?? gateOf(cards.find(card => card.item === id)?.revealWhen);
    };
    const found: string[] = [];
    for (const card of cards) {
        const text = wordsOf(card).join('\n');
        const opensWith = gateOf(card.revealWhen) ?? gateOf(items.get(card.item ?? '')?.revealWhen);
        for (const [id, other] of items) {
            const gate = held(id);
            const name = new RegExp(
                `(^|[^\\p{L}\\p{N}])${escaped(other.label)}(?![\\p{L}\\p{N}])`,
                'iu',
            );
            if (other.label.length < MIN_TITLE_LETTERS || gate === null) continue;
            if (opensWith?.includes(gate) || !name.test(text)) continue;
            found.push(`${card.id} names ${id}`);
        }
    }
    return found;
}

/** What stands in the way: a name with no entry on the list, an entry with no reason, and an entry no card needs any more. */
export function unexplained(found: readonly string[], allowed: Record<string, string>): string[] {
    const allowedNames = Object.keys(allowed);
    return [
        ...found
            .filter(name => !allowedNames.includes(name))
            .map(name => `${name}: not on the list`),
        ...allowedNames
            .filter(name => allowed[name]?.trim() === '')
            .map(name => `${name}: the list gives no reason`),
        ...allowedNames
            .filter(name => !found.includes(name))
            .map(name => `${name}: on the list, and no card needs it any more`),
    ];
}

const [first] = plugin.packs;

describe('the words of an item card', () => {
    if (!first) throw new Error('the plugin has no pack');
    const gate = { flag: 'dream_nail' };
    const make = (card: Partial<ReferenceEntry>, other = {}) =>
        ({
            ...first.catalogue,
            items: [
                { id: 'flower', label: 'Delicate Flower', revealWhen: { flag: 'flower' } },
                { id: 'nail', label: 'Dream Nail', revealWhen: gate, ...other },
                { id: 'map', label: 'Map' },
                { id: 'lantern', label: 'Lantern' },
                { id: 'orb', label: 'Orb', revealWhen: gate },
            ],
            itemGuide: [{ id: 'flower-card', title: 'Delicate Flower', item: 'flower', ...card }],
            reference: [],
        }) satisfies Catalogue;

    it('TEMPLATE-52: a held-back item named in a card is reported, by card and item', () => {
        expect(cardNames(make({ summary: 'Give it to the seer with the dream nail.' }))).toEqual([
            'flower-card names nail',
        ]);
    });

    it.each<[string, Partial<ReferenceEntry>]>([
        ['its notes', { notes: ['Kept for the Dream Nail.'] }],
        ['its uses', { uses: ['Wakes the DREAM NAIL'] }],
        ['its where', { where: 'Past the Dream Nail gate.' }],
        ['a row of it', { rows: [{ label: 'Does', text: 'Needs the Dream Nail' }] as never }],
    ])('TEMPLATE-52: reads %s', (_, card) => {
        expect(cardNames(make(card))).toEqual(['flower-card names nail']);
    });

    it('TEMPLATE-52: leaves alone an item that is never held back, a short title, and the card’s own', () => {
        expect(
            cardNames(make({ summary: 'Shown on the Map. A Delicate Flower, an Orb, a Lantern.' })),
        ).toEqual([]);
        expect(cardNames(make({ summary: 'Nothing named.' }))).toEqual([]);
    });

    it('TEMPLATE-52: matches whole words only, and reads no id or condition', () => {
        expect(cardNames(make({ summary: 'The Dream Nailing song.' }))).toEqual([]);
        expect(cardNames(make({ revealWhen: { flag: 'Dream Nail' }, summary: 'x' }))).toEqual([]);
    });

    it('TEMPLATE-52: a card that opens under the named item’s gate may name it', () => {
        const card = { summary: 'Give it to the seer with the dream nail.', revealWhen: gate };
        expect(cardNames(make(card))).toEqual([]);
    });

    it('TEMPLATE-52: a gate on the named item’s own card holds its name back too', () => {
        const catalogue = make({ summary: 'Use the dream nail.' }, { revealWhen: undefined });
        const withCard = {
            ...catalogue,
            itemGuide: [
                ...(catalogue.itemGuide ?? []),
                { id: 'nail-card', title: 'Dream Nail', item: 'nail', revealWhen: gate },
            ],
        };
        expect(cardNames(withCard)).toEqual(['flower-card names nail']);
    });

    it('TEMPLATE-53: a name on the list, with a reason, passes; others, and a stale entry, fail', () => {
        const found = ['a names b', 'c names d'];
        expect(unexplained(found, { 'a names b': 'b is on the box', 'c names d': 'x' })).toEqual(
            [],
        );
        expect(unexplained(found, { 'a names b': 'why' })).toEqual(['c names d: not on the list']);
        expect(unexplained(['a names b'], { 'a names b': '  ' })).toEqual([
            'a names b: the list gives no reason',
        ]);
        expect(unexplained([], { 'a names b': 'why' })).toEqual([
            'a names b: on the list, and no card needs it any more',
        ]);
    });
});

it.each(plugin.packs.map(pack => [pack.id, pack.catalogue] as const))(
    'TEMPLATE-53: %s: no card names an item that is held back, unless it says why',
    (id, catalogue) => {
        expect(unexplained(cardNames(catalogue), NAMES_ON_PURPOSE[id] ?? {})).toEqual([]);
    },
);
