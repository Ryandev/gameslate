import type {
    CollectibleEntry,
    CollectibleSet,
    GameManifest,
    PackData,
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
    row?: CollectibleEntry;
}) => {
    const set = over.set ?? FILE_SET;
    const { catalogue } = packData({
        ...pack([set]).catalogue,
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
            scopeAt('all', { manifest, visited: over.visited ?? [] }),
        );
    const r = render(view(over.load));
    r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
    const lines = () =>
        [...r.container.querySelectorAll('.mm-mask-detail .facts > dt')].map(dt => [
            dt.textContent,
            dt.nextElementSibling?.textContent,
        ]);
    return { lines, later: (load: CollectibleLoad) => r.rerender(view(load)) };
};

describe('ITEMS-106: rows loaded from a set’s local file', () => {
    it('gives the card the rows the list shows, once the file has loaded', () => {
        const card = cardLines({ load: { status: 'loading' } });
        expect(card.lines()).toEqual([]);
        card.later(ready([ROW]));
        expect(card.lines()).toEqual([
            ['Where', 'In the armoury.'],
            ['Who can wear it', 'Fighter'],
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
    const quest = { ...FILE_SET, factLabels: undefined };
    const lines = (entry: Partial<ReferenceEntry>, set: CollectibleSet = quest) =>
        cardLines({ set, load: ready([ROW]), entry }).lines();

    it('Where: the entry says it, the row adds its Needs and Reward only', () => {
        expect(lines({ where: 'Somewhere else.' })).toEqual([
            ['Where', 'Somewhere else.'],
            ['Needs', 'Fighter'],
            ['Reward', 'Cuts well.'],
        ]);
    });
    it('Needs: the entry says it (in words or in items), the row adds its Where and Reward only', () => {
        const said = [
            ['Needs', 'A key'],
            ['Where', 'In the armoury.'],
            ['Reward', 'Cuts well.'],
        ];
        expect(lines({ needsText: 'A key' })).toEqual(said);
        expect(lines({ needs: ['potion'] }).map(([label]) => label)).toEqual([
            'Needs',
            'Where',
            'Reward',
        ]);
    });
    it('Reward: the entry says it, the row adds its Where and Needs only', () => {
        expect(lines({ reward: 'Heals.' })).toEqual([
            ['Reward', 'Heals.'],
            ['Where', 'In the armoury.'],
            ['Needs', 'Fighter'],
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
            ['Who can wear it', 'Fighter'],
            ['What it does', 'Cuts well.'],
        ]);
    });
    it('the entry’s Needs is not the list’s Who can wear it, and its Where is the same Where', () => {
        expect(lines({ needsText: 'A key', where: 'Here.' }, FILE_SET)).toEqual([
            ['Where', 'Here.'],
            ['Needs', 'A key'],
            ['Who can wear it', 'Fighter'],
            ['What it does', 'Cuts well.'],
        ]);
    });
    it('says nothing twice when the entry has all three, and adds nothing', () => {
        expect(lines({ where: 'Here.', needsText: 'A key', reward: 'Heals.' })).toEqual([
            ['Where', 'Here.'],
            ['Needs', 'A key'],
            ['Reward', 'Heals.'],
        ]);
    });
});
