import type {
    CollectibleEntry,
    CollectibleSet,
    GameManifest,
    PackData,
    SpoilerLevel,
    ReferenceEntry,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { stubGuide } from '../testing/guide.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { InventoryLayouts } from './InventoryLayouts.js';
import { tileCardFacts, tileRowSource } from './tile-card-facts.js';
import type { CollectibleLoad } from './useCollectibleEntries.js';

/* ITEMS-106: the rows a card reads are the list's own; the guide entry comes first and the row adds
 * only what the entry does not already say */

const ROW: CollectibleEntry = {
    id: 'sword',
    name: 'Sword',
    collectedBy: { flag: 'sword' },
    where: 'In the armoury.',
    needs: [['Fighter']],
    reward: 'Cuts well.',
};
const FILE_SET: CollectibleSet = {
    id: 'gear',
    title: 'Gear',
    noun: 'piece of gear',
    factLabels: 'thing',
    localSource: { file: 'gear.json', key: 'gear' },
};
const GUIDE: ReferenceEntry = { id: 'g', title: 'Sword', item: 'sword' };
const pack = (sets: CollectibleSet[]): PackData =>
    packData({
        items: [{ id: 'sword', label: 'Sword' }],
        inventoryLayouts: [
            { kind: 'slotGrid', id: 'pouch', title: 'Pouch', columns: 3, slots: ['sword'] },
        ],
        collectibles: sets,
    });
const ready = (rows: CollectibleEntry[]): CollectibleLoad => ({
    status: 'ready',
    bySet: { gear: rows },
});

const cardLines = (over: {
    set?: CollectibleSet;
    load: CollectibleLoad;
    entry?: Partial<ReferenceEntry>;
    manifest?: GameManifest | null;
    visited?: string[];
    rows?: CollectibleEntry[];
    level?: SpoilerLevel;
    /** the item's own loose `source` line */
    source?: string;
}) => {
    const set = over.set ?? FILE_SET;
    const { catalogue } = packData({
        ...pack([set]).catalogue,
        items: [{ id: 'sword', label: 'Sword', source: over.source }],
        itemGuide: over.entry ? [{ ...GUIDE, ...over.entry }] : [],
    });
    const manifest = over.manifest ?? null;
    const view = (load: CollectibleLoad) =>
        underSpoilers(
            <InventoryLayouts
                catalogue={catalogue}
                state={state({ flags: { sword: false, seen: true }, inventory: ['sword'] })}
                iconUrl={() => null}
                onAsk={() => undefined}
                onOpenCounter={() => undefined}
                guide={stubGuide()}
                checklistSets={new Set()}
                hideFound={false}
                tileRows={tileRowSource({ pack: { catalogue }, load, manifest })}
            />,
            scopeAt(over.level ?? 'all', { manifest, visited: over.visited ?? [] }),
        );
    const shown = render(view(over.load));
    shown.click(shown.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
    const lines = () =>
        [...shown.container.querySelectorAll('.mm-mask-detail .facts > dt')].map(dt => [
            dt.textContent,
            dt.nextElementSibling?.textContent,
        ]);
    const foot = () => shown.container.querySelector('.mm-mask-detail .bomber-meta')?.textContent;
    return { lines, foot, later: (load: CollectibleLoad) => shown.rerender(view(load)) };
};

describe('ITEMS-106: rows loaded from a set’s local file', () => {
    it('gives the card the rows the list shows, once the file has loaded', () => {
        const card = cardLines({ load: { status: 'loading' } });
        expect(card.lines()).toEqual([]);
        card.later(ready([ROW]));
        expect(card.lines()).toEqual([
            ['Where', 'In the armoury.'],
            ['Who can use it', 'Fighter'],
            ['What it does', 'Cuts well.'],
        ]);
    });

    it('gives nothing while the file is absent or invalid, and draws declared rows at once', () => {
        expect(cardLines({ load: { status: 'absent' } }).lines()).toEqual([]);
        expect(cardLines({ load: { status: 'invalid', reason: 'bad' } }).lines()).toEqual([]);
        const declared = { ...FILE_SET, localSource: undefined, entries: [ROW] };
        expect(cardLines({ set: declared, load: { status: 'loading' } }).lines()[0]).toEqual([
            'Where',
            'In the armoury.',
        ]);
    });
});

describe('ITEMS-106: the row’s place is the list’s place (SPOILERS-07)', () => {
    const manifest = { locations: { fire: { name: 'Fire Temple' } } } as unknown as GameManifest;
    const placed = { ...ROW, locationId: 'fire' };
    const sourceOf = (row: CollectibleEntry) =>
        tileRowSource({ pack: pack([FILE_SET]), load: ready([row]), manifest });
    const card = (visited: string[]) =>
        tileCardFacts({
            source: sourceOf(placed),
            catalogue: pack([FILE_SET]).catalogue,
            itemId: 'sword',
            state: state({ flags: { sword: false } }),
            scope: scopeAt('left', { manifest, visited }),
            entry: undefined,
        });

    it('names the place as the list does: the registry’s name for its id', () => {
        expect(sourceOf(placed).placeName(placed)).toBe('Fire Temple');
    });
    it('gives a row in an unvisited area nothing, and the same row once visited its facts', () => {
        const held = { ...placed, revealWhen: { flag: 'seen' } };
        const at = (visited: string[]) =>
            tileCardFacts({
                source: sourceOf(held),
                catalogue: pack([FILE_SET]).catalogue,
                itemId: 'sword',
                state: state({ flags: { sword: false, seen: true } }),
                scope: scopeAt('left', { manifest, visited }),
                entry: undefined,
            });
        expect(at([])).toBeUndefined();
        expect(at(['fire'])?.where).toBe('In the armoury.');
        expect(card([])).toBeUndefined();
    });
});

describe('ITEMS-106: a guide entry first, the row adds only what it does not say', () => {
    const lines = (entry: Partial<ReferenceEntry>, set: CollectibleSet = FILE_SET) =>
        cardLines({ set, load: ready([ROW]), entry }).lines();

    it('Where: the entry says it, the row adds its Who can use it and What it does only', () => {
        expect(lines({ where: 'Somewhere else.' })).toEqual([
            ['Where', 'Somewhere else.'],
            ['Who can use it', 'Fighter'],
            ['What it does', 'Cuts well.'],
        ]);
    });
    it('the entry says Where, the row has Where and What it does: only What it does is added', () => {
        const set = { ...FILE_SET, localSource: undefined };
        const row = { ...ROW, needs: undefined };
        const card = cardLines({
            set: { ...set, entries: [row] },
            load: { status: 'loading' },
            entry: { where: 'Somewhere else.' },
        });
        expect(card.lines()).toEqual([
            ['Where', 'Somewhere else.'],
            ['What it does', 'Cuts well.'],
        ]);
    });
    it('a line under other words is not the same line: the entry’s Reward, the list’s What it does', () => {
        expect(lines({ reward: 'Heals.' }, FILE_SET)).toEqual([
            ['Reward', 'Heals.'],
            ['Where', 'In the armoury.'],
            ['Who can use it', 'Fighter'],
            ['What it does', 'Cuts well.'],
        ]);
    });
    it('the entry’s Needs is not the list’s Who can use it, and its Where is the same Where', () => {
        expect(lines({ needsText: 'A key', where: 'Here.' }, FILE_SET)).toEqual([
            ['Where', 'Here.'],
            ['Needs', 'A key'],
            ['Who can use it', 'Fighter'],
            ['What it does', 'Cuts well.'],
        ]);
    });
    it('says Where once when the entry and the row both have it', () => {
        expect(lines({ where: 'Here.' }).filter(([label]) => label === 'Where')).toEqual([
            ['Where', 'Here.'],
        ]);
    });
});

describe('ITEMS-106: a guide entry held back by its own reveal', () => {
    const heldEntry = { revealWhen: { flag: 'never' }, where: 'The entry’s Where.' };

    it('shows the row under the row’s own rules when the row may show', () => {
        const card = cardLines({ load: ready([ROW]), entry: heldEntry });
        expect(card.lines()).toEqual([
            ['Where', 'In the armoury.'],
            ['Who can use it', 'Fighter'],
            ['What it does', 'Cuts well.'],
        ]);
    });
    it('shows nothing when neither the entry nor the row may show', () => {
        const held = { ...ROW, revealWhen: { flag: 'never' } };
        const card = cardLines({ load: ready([held]), entry: heldEntry, level: 'left' });
        expect(card.lines()).toEqual([]);
    });
});

describe('ITEMS-109: a Where stands once on the card', () => {
    it('leaves out the loose foot line when the guide entry already says it', () => {
        const card = cardLines({
            load: ready([]),
            entry: { where: 'In the armoury.' },
            source: 'In the armoury.',
        });
        expect(card.lines().filter(([label]) => label === 'Where')).toEqual([
            ['Where', 'In the armoury.'],
        ]);
        expect(card.foot()).toBeUndefined();
    });
    it('leaves it out when the list row says it, and when the foot says it as a "Where:" line', () => {
        const card = cardLines({ load: ready([ROW]), source: 'Where: In the armoury' });
        expect(card.lines()[0]).toEqual(['Where', 'In the armoury.']);
        expect(card.foot()).toBeUndefined();
    });
    it('keeps a foot line that says something else, or when no Where is drawn', () => {
        const other = cardLines({
            load: ready([]),
            entry: { where: 'In the armoury.' },
            source: 'A gift from the king.',
        });
        expect(other.foot()).toBe('A gift from the king.');
        expect(cardLines({ load: ready([]), source: 'In the armoury.' }).foot()).toBe(
            'In the armoury.',
        );
    });
    it('keeps the foot line while the only Where is a held-back entry’s', () => {
        const card = cardLines({
            load: ready([]),
            entry: { where: 'In the armoury.', revealWhen: { flag: 'never' } },
            source: 'In the armoury.',
        });
        expect(card.lines()).toEqual([]);
        expect(card.foot()).toBe('In the armoury.');
    });
});
