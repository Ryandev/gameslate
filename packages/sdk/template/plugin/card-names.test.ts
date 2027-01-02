import type { Catalogue, ReferenceEntry } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import plugin from './live.js';

/*
 * A card that says what a held thing does can name another thing the player hasn't met: Hollow Knight's
 * Delicate Flower named the dreamgate, and the Godtuner the dream nail, while the pack's own test looked
 * for places and people only (2027-01-02). This reads every word of an item's card, and fails on the
 * title of another item whose name is held back (`revealWhen` on the item or on its own card) unless the
 * card opens under that same gate. A gate on the card's own item (`{ has: <that item> }`) is no gate: the
 * card opens exactly when the thing is held. A card that names one on purpose stands on the list below,
 * each with its reason: "the flower is only found where the gate is open" is a reason, "fine" is not.
 *
 * What it leaves out, on purpose and to keep the noise down (counting them all brought back 149 hits on
 * Final Fantasy VII's and 12 on Ship of Harkinian's characters and materia): an item with no `revealWhen`
 * (the app shows one not yet found as "?" at spoiler level 2 and leaves it out at level 1, SPOILERS-05, so
 * naming such an item can still be a spoiler), an item with a `count` (goods held in numbers), a title under
 * four letters, the category of a thing one buys again, and a card with a gate of its own. A pack it could
 * compare nothing in is named in the run's output, with why (`lookedAtNothing`).
 */

/* the categories of the things one can buy again (a potion, a bomb): what a shop sells is met more than once, so
 * naming it is no spoiler. Keys, abilities, songs and story things are found once and are not on this list. Empty
 * here: a plugin fills it with its own shop categories, each with a comment saying what the category holds. */
export const BOUGHT_CATEGORIES: ReadonlySet<string> = new Set();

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
/* a gate on the card's own item opens the card exactly when the thing is held: no gate at all */
const gateBeyondOwn = (condition: unknown, itemId: string | undefined) => {
    const gate = gateOf(condition);
    return gate === JSON.stringify({ has: itemId }) ? null : gate;
};

/* the item cards of a catalogue, and the items by id */
function cardsAndItems(catalogue: Catalogue) {
    const sections = [
        ...catalogue.reference,
        ...(catalogue.itemGuide?.length ? [{ id: 'itemGuide', entries: catalogue.itemGuide }] : []),
    ];
    const cards: ReferenceEntry[] = sections.flatMap(s => s.entries).filter(e => e.item);
    return { cards, items: new Map(catalogue.items.map(item => [item.id, item])) };
}

/* the gate that holds a card's own opening: its own, else its item's */
const opensWithOf = (card: ReferenceEntry, items: Map<string, Catalogue['items'][number]>) =>
    gateBeyondOwn(card.revealWhen, card.item) ??
    gateBeyondOwn(items.get(card.item ?? '')?.revealWhen, card.item);

/* an item whose title is held back, and which a card may not name: not goods, not a thing bought again */
const holdsNameBack = (
    item: Catalogue['items'][number],
    cards: ReferenceEntry[],
    bought: ReadonlySet<string>,
) => {
    const gate =
        gateOf(item.revealWhen) ?? gateOf(cards.find(card => card.item === item.id)?.revealWhen);
    const isGoods = item.count !== undefined || bought.has(item.category ?? '');
    return gate !== null && !isGoods && item.label.length >= MIN_TITLE_LETTERS;
};

/* the items whose titles are long enough to name, the longest title first */
const longestFirst = (items: Map<string, Catalogue['items'][number]>) =>
    [...items]
        .filter(([, item]) => item.label.length >= MIN_TITLE_LETTERS)
        .sort((long, short) => short[1].label.length - long[1].label.length);

/** `<card id> names <item id>` for each card that names a held-back item it doesn't open with. */
export function cardNames(
    catalogue: Catalogue,
    bought: ReadonlySet<string> = BOUGHT_CATEGORIES,
): string[] {
    const { cards, items } = cardsAndItems(catalogue);
    const found: string[] = [];
    for (const card of cards) {
        const text = wordsOf(card).join('\n');
        /* certain cases only: a card with a gate of its own may still open after the named thing (the gates can
         * be named conditions), so only a card that opens with no gate at all is reported */
        if (opensWithOf(card, items) !== null) continue;
        const ownTitle = items.get(card.item ?? '')?.label.toLowerCase();
        /* longest title first: a title the text names inside a longer one (the guardian inside "<guardian> Card") is
         * part of that name, so the span is taken out of the text before the shorter titles are tried */
        let left = text;
        for (const [id, other] of longestFirst(items)) {
            const name = new RegExp(
                `(^|[^\\p{L}\\p{N}])${escaped(other.label)}(?![\\p{L}\\p{N}])`,
                'iu',
            );
            if (!name.test(left)) continue;
            /* two things with the same title (a card and the guardian it summons): the card names itself */
            const isOwn = other.label.toLowerCase() === ownTitle;
            const reported = !isOwn && holdsNameBack(other, cards, bought);
            if (reported) found.push(`${card.id} names ${id}`);
            /* only a title that is reported itself, or is the card's own, takes its words out: a longer title
             * nothing is said of ("a Dream Nail Shard" with no gate) hides nothing held back inside it */
            if (reported || isOwn) left = left.replace(new RegExp(name.source, 'giu'), '\n');
        }
    }
    return found;
}

/** Why the check could compare nothing in a catalogue: no item card, every card gated, or nothing whose name is
 * held back; null when it could. */
export function lookedAtNothing(
    catalogue: Catalogue,
    bought: ReadonlySet<string> = BOUGHT_CATEGORIES,
): 'no item card' | 'every card gated' | 'nothing gated' | null {
    const { cards, items } = cardsAndItems(catalogue);
    if (cards.length === 0) return 'no item card';
    if (cards.every(card => opensWithOf(card, items) !== null)) return 'every card gated';
    if (![...items.values()].some(item => holdsNameBack(item, cards, bought)))
        return 'nothing gated';
    return null;
}

/** A pack id on `NAMES_ON_PURPOSE`, or a category on `BOUGHT_CATEGORIES`, that the plugin does not have: a renamed
 * pack or category leaves a stale list otherwise. */
export function staleEntries(
    packs: readonly { id: string; catalogue: Catalogue }[],
    onPurpose: Record<string, unknown>,
    bought: ReadonlySet<string>,
): string[] {
    const categories = new Set(packs.flatMap(pack => pack.catalogue.items.map(i => i.category)));
    return [
        ...Object.keys(onPurpose)
            .filter(id => !packs.some(pack => pack.id === id))
            .map(id => `NAMES_ON_PURPOSE names a pack, ${id}, that the plugin does not have`),
        ...[...bought]
            .filter(category => !categories.has(category))
            .map(
                category =>
                    `BOUGHT_CATEGORIES names a category, ${category}, that no item of the plugin has`,
            ),
    ];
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
                { id: 'flower', label: 'Delicate Flower' },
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

    it('TEMPLATE-52: leaves out on purpose an item with no revealWhen, a short title, and the card’s own', () => {
        expect(
            cardNames(make({ summary: 'Shown on the Map. A Delicate Flower, an Orb, a Lantern.' })),
        ).toEqual([]);
        expect(cardNames(make({ summary: 'Nothing named.' }))).toEqual([]);
    });

    it('TEMPLATE-52: a thing whose own title is the same word as the one named is left out', () => {
        const base = make({ summary: 'Call the dream nail.' });
        const twin = {
            ...base,
            items: base.items.map(item =>
                item.id === 'flower' ? { ...item, label: 'Dream Nail' } : item,
            ),
        };
        expect(cardNames(base)).toEqual(['flower-card names nail']);
        expect(cardNames(twin)).toEqual([]);
    });

    describe('TEMPLATE-52: the longest title first', () => {
        const base = make({});
        const withGuardian = (summary: string) => ({
            ...base,
            items: [
                ...base.items,
                { id: 'guardian', label: 'Doomtrain', revealWhen: gate },
                { id: 'guardian-card', label: 'Doomtrain Card', revealWhen: gate },
            ],
            itemGuide: [{ id: 'flower-card', title: 'Delicate Flower', item: 'flower', summary }],
        });

        it('a card that names the long title names it alone, not the shorter one inside it', () => {
            expect(cardNames(withGuardian('Needs the Doomtrain Card.'))).toEqual([
                'flower-card names guardian-card',
            ]);
        });

        it('a card that names the short title alone still reports it', () => {
            expect(cardNames(withGuardian('Summons Doomtrain.'))).toEqual([
                'flower-card names guardian',
            ]);
        });

        it('a card that names both separately reports both', () => {
            expect(
                cardNames(
                    withGuardian('Needs the Doomtrain Card. Later it calls Doomtrain.'),
                ).sort(),
            ).toEqual(['flower-card names guardian', 'flower-card names guardian-card']);
        });
    });

    describe('TEMPLATE-52: a longer title takes its words out only when it is reported itself or is the card’s own', () => {
        const base = make({});
        const trade = (extra: Record<string, unknown>) => ({
            ...base,
            items: [...base.items, { id: 'shard', label: 'Dream Nail Shard', ...extra }],
            itemGuide: [
                {
                    id: 'flower-card',
                    title: 'Delicate Flower',
                    item: 'flower',
                    summary: 'Trade a Dream Nail Shard.',
                },
            ],
        });

        it('a longer title with no gate hides nothing held back inside it', () => {
            expect(cardNames(trade({}))).toEqual(['flower-card names nail']);
        });

        it('nor does a longer title of something counted', () => {
            expect(cardNames(trade({ count: 'shards' }))).toEqual(['flower-card names nail']);
        });

        it('a longer title that is itself reported takes its words out: one hit, not two', () => {
            expect(cardNames(trade({ revealWhen: gate }))).toEqual(['flower-card names shard']);
        });
    });

    it('TEMPLATE-52: certain cases only: a card with a gate of its own, or whose item has one, is left to its author', () => {
        const words = { summary: 'Give it to the seer with the dream nail.' };
        expect(cardNames(make({ ...words, revealWhen: { flag: 'other' } }))).toEqual([]);
        const gated = make(words);
        const itemGated = {
            ...gated,
            items: gated.items.map(item =>
                item.id === 'flower' ? { ...item, revealWhen: { flag: 'flower' } } : item,
            ),
        };
        expect(cardNames(itemGated)).toEqual([]);
    });

    it('TEMPLATE-52: a gate on the card’s own item is no gate: the card opens exactly when the thing is held', () => {
        const words = { summary: 'Give it to the seer with the dream nail.' };
        const own = { has: 'flower' };
        expect(cardNames(make({ ...words, revealWhen: own }))).toEqual(['flower-card names nail']);
        const gated = make(words);
        const itemOwn = {
            ...gated,
            items: gated.items.map(item =>
                item.id === 'flower' ? { ...item, revealWhen: own } : item,
            ),
        };
        expect(cardNames(itemOwn)).toEqual(['flower-card names nail']);
        /* another thing's gate, or a gate with more in it, is still left to its author */
        expect(cardNames(make({ ...words, revealWhen: { has: 'map' } }))).toEqual([]);
        expect(cardNames(make({ ...words, revealWhen: { all: [own, { has: 'map' }] } }))).toEqual(
            [],
        );
    });

    it('TEMPLATE-52: finds what #1617 came from: Hollow Knight’s Delicate Flower and Godtuner, as the repo wrote them', () => {
        /* the shape the unreleased Hollow Knight pack had (its card and its item opening when the thing is held) */
        const held = (id: string) => ({ has: id });
        const catalogue = {
            ...first.catalogue,
            items: [
                {
                    id: 'delicate_flower',
                    label: 'Delicate Flower',
                    revealWhen: held('delicate_flower'),
                },
                { id: 'godtuner', label: 'Godtuner', revealWhen: held('godtuner') },
                { id: 'dreamgate', label: 'Dreamgate', revealWhen: held('dreamgate') },
                { id: 'dream_nail', label: 'Dream Nail', revealWhen: held('dream_nail') },
            ],
            itemGuide: [
                {
                    id: 'delicate_flower-card',
                    title: 'Delicate Flower',
                    item: 'delicate_flower',
                    revealWhen: held('delicate_flower'),
                    uses: ['Set it down at the Dreamgate.'],
                },
                {
                    id: 'godtuner-card',
                    title: 'Godtuner',
                    item: 'godtuner',
                    revealWhen: held('godtuner'),
                    summary: 'Tunes the Dream Nail.',
                },
            ],
            reference: [],
        } satisfies Catalogue;
        expect(cardNames(catalogue)).toEqual([
            'delicate_flower-card names dreamgate',
            'godtuner-card names dream_nail',
        ]);
    });

    it('TEMPLATE-52: an item with a `count` (held in numbers, as goods are) is left out', () => {
        const words = { summary: 'Give it to the seer with the dream nail.' };
        expect(cardNames(make(words, { count: 'nail' }))).toEqual([]);
    });

    it('TEMPLATE-52: a thing one buys again is not a spoiler: its category is named by the plugin and left out', () => {
        const words = { summary: 'Give it to the seer with the dream nail.' };
        const shop = make(words, { category: 'shop' });
        expect(cardNames(shop)).toEqual(['flower-card names nail']);
        expect(cardNames(shop, new Set(['shop']))).toEqual([]);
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

describe('what the check looked at', () => {
    const base = () => {
        if (!first) throw new Error('the plugin has no pack');
        return first.catalogue;
    };
    const item = (id: string, label: string, more = {}) => ({ id, label, ...more });
    const card = (id: string, more = {}) => ({ id, title: id, item: id, summary: 'x', ...more });
    const gated = { flag: 'found' };
    const catalogue = (items: Catalogue['items'], itemGuide: ReferenceEntry[]): Catalogue => ({
        ...base(),
        items,
        itemGuide,
        reference: [],
    });

    it.each<[string, Catalogue, string | null]>([
        ['a pack with no item card', catalogue([item('sword', 'Sword')], []), 'no item card'],
        [
            'a pack whose every card is gated',
            catalogue(
                [item('sword', 'Sword'), item('bow', 'Longbow', { revealWhen: gated })],
                [card('sword', { revealWhen: { flag: 'other' } })],
            ),
            'every card gated',
        ],
        [
            'a pack where nothing is held back',
            catalogue([item('sword', 'Sword'), item('bow', 'Longbow')], [card('sword')]),
            'nothing gated',
        ],
        [
            'a pack whose gated things are goods counted, or bought again',
            catalogue(
                [
                    item('sword', 'Sword'),
                    item('soft', 'Soft', { revealWhen: gated, count: 'soft' }),
                ],
                [card('sword')],
            ),
            'nothing gated',
        ],
        [
            'a card that opens when its own thing is held is not gated',
            catalogue(
                [item('sword', 'Sword'), item('bow', 'Longbow', { revealWhen: gated })],
                [card('sword', { revealWhen: { has: 'sword' } })],
            ),
            null,
        ],
        [
            'a pack it can compare',
            catalogue(
                [item('sword', 'Sword'), item('bow', 'Longbow', { revealWhen: gated })],
                [card('sword')],
            ),
            null,
        ],
    ])('TEMPLATE-54: says why it looked at nothing in %s', (_, made, why) => {
        expect(lookedAtNothing(made, new Set())).toBe(why);
    });

    it('TEMPLATE-54: a thing one buys again is no comparison either', () => {
        const made = catalogue(
            [
                item('sword', 'Sword'),
                item('potion', 'Potion', { revealWhen: gated, category: 'shop' }),
            ],
            [card('sword')],
        );
        expect(lookedAtNothing(made, new Set())).toBeNull();
        expect(lookedAtNothing(made, new Set(['shop']))).toBe('nothing gated');
    });

    it('TEMPLATE-55: a pack id or a shop category that does not exist is stale', () => {
        const packs = [
            { id: 'a', catalogue: catalogue([item('x', 'Xxxx', { category: 'shop' })], []) },
        ];
        expect(staleEntries(packs, { a: { 'c names i': 'why' } }, new Set(['shop']))).toEqual([]);
        expect(staleEntries(packs, { b: { 'c names i': 'why' } }, new Set())).toEqual([
            'NAMES_ON_PURPOSE names a pack, b, that the plugin does not have',
        ]);
        expect(staleEntries(packs, {}, new Set(['potions']))).toEqual([
            'BOUGHT_CATEGORIES names a category, potions, that no item of the plugin has',
        ]);
    });
});

describe('the plugin’s own lists', () => {
    it('TEMPLATE-55: name only packs and categories the plugin has', () => {
        expect(staleEntries(plugin.packs, NAMES_ON_PURPOSE, BOUGHT_CATEGORIES)).toEqual([]);
    });
});

/* one line for each pack the check looked at nothing in, so a pass is never mistaken for a look */
it.each(plugin.packs.map(pack => [pack.id, pack.catalogue] as const))(
    'TEMPLATE-54: %s: says when there was nothing to compare',
    (id, catalogue) => {
        const why = lookedAtNothing(catalogue, BOUGHT_CATEGORIES);
        if (why !== null) console.warn(`card-names: ${id}: looked at nothing (${why})`);
        expect([null, 'no item card', 'every card gated', 'nothing gated']).toContain(why);
    },
);

it.each(plugin.packs.map(pack => [pack.id, pack.catalogue] as const))(
    'TEMPLATE-53: %s: no card names an item that is held back, unless it says why',
    (id, catalogue) => {
        expect(unexplained(cardNames(catalogue), NAMES_ON_PURPOSE[id] ?? {})).toEqual([]);
    },
);
