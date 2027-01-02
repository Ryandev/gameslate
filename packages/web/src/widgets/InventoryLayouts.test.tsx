import type { GameState, SpoilerLevel } from '@mabelguide/sdk';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { stubGuide } from '../testing/guide.js';
import { describe, expect, it, vi } from 'vitest';
import { render, spokenDescription, spokenText } from '../testing/render.js';
import { packData, state } from '../testing/fixtures.js';
import { InventoryLayouts } from './InventoryLayouts.js';

const noop = () => undefined;
const factLines = (el: Element | null | undefined) =>
    [...(el?.querySelectorAll('.facts > dt') ?? [])].map(dt => [
        dt.textContent,
        dt.nextElementSibling?.textContent,
    ]);

function renderLayouts(
    catalogue: Parameters<typeof packData>[0],
    counters: Record<string, number>,
    /** null: the game isn't reading its inventory */
    inventory: string[] | null = [],
    {
        guide = stubGuide(),
        level = 'all',
        reveals = [],
        onReveal = noop,
        hideFound = false,
        icons = false,
        onAsk = noop,
        flags = {},
    }: {
        guide?: ReturnType<typeof stubGuide>;
        level?: SpoilerLevel;
        reveals?: string[];
        onReveal?: (key: string) => void;
        hideFound?: boolean;
        icons?: boolean;
        onAsk?: () => void;
        flags?: Record<string, boolean>;
    } = {},
) {
    const { inventory: _unread, ...unread } = state({ counters, flags });
    return render(
        underSpoilers(
            <InventoryLayouts
                catalogue={packData(catalogue).catalogue}
                state={inventory === null ? unread : state({ counters, inventory, flags })}
                iconUrl={id => (icons && id ? `/icons/${id}.webp` : null)}
                onAsk={onAsk}
                onOpenCounter={noop}
                guide={guide}
                checklistSets={new Set()}
                hideFound={hideFound}
            />,
            scopeAt(level, { reveals }),
            onReveal,
        ),
    );
}

const bottles = {
    counters: [
        { id: 'p1', label: 'Player 1' },
        { id: 'p2', label: 'Player 2' },
    ],
};

describe('InventoryLayouts', () => {
    it('SPOILERS-18: a counter whose pack reveal doesn\'t hold is a "?" card at level 2, gone at level 1, and drawn once counted', () => {
        const pearls = {
            counters: [{ id: 'pearls', label: 'Pearls', max: 3, revealWhen: { flag: 'seen' } }],
            inventoryLayouts: [
                { kind: 'counters' as const, id: 'c', title: 'Quest', counters: ['pearls'] },
            ],
        };
        const at = (level: SpoilerLevel, value: number) =>
            renderLayouts(pearls, { pearls: value }, [], { level });
        const masked = at('left', 0);
        expect(masked.text()).not.toContain('Pearls');
        expect(masked.container.querySelector('.is-unseen')).not.toBeNull();
        expect(masked.button('Reveal')).toBeDefined();
        expect(at('found', 0).text()).not.toContain('Pearls');
        expect(at('found', 0).container.querySelector('.is-unseen')).toBeNull();
        expect(at('found', 1).text()).toContain('Pearls');
        expect(at('all', 0).text()).toContain('Pearls');
    });

    it('SPOILERS-18: a row of counters whose pack reveal doesn\'t hold is one "?" row at level 2, gone at level 1, until one is counted', () => {
        const charts = {
            counters: [
                { id: 'charts', label: 'Charts', max: 3 },
                { id: 'maps', label: 'Sea maps' },
            ],
            inventoryLayouts: [
                {
                    kind: 'counters' as const,
                    id: 'sea',
                    title: 'Salvage',
                    counters: ['charts', 'maps'],
                    revealWhen: { flag: 'seen' },
                },
            ],
        };
        const at = (level: SpoilerLevel, counters: Record<string, number>) =>
            renderLayouts(charts, counters, [], { level });
        const masked = at('left', { charts: 0, maps: 0 });
        expect(masked.text()).not.toMatch(/Charts|Sea maps|Salvage/);
        expect(masked.container.querySelector('[data-unseen="layout:sea"]')).not.toBeNull();
        expect(masked.button('Reveal')).toBeDefined();
        expect(at('found', { charts: 0, maps: 0 }).container.textContent).toBe('');
        /* one counted: the row is the player's own now */
        expect(at('found', { charts: 0, maps: 2 }).text()).toContain('Salvage');
        expect(at('left', { charts: 0, maps: 0 }).text()).not.toContain('Salvage');
        expect(at('all', { charts: 0, maps: 0 }).text()).toMatch(/Salvage.*Charts.*Sea maps/);
        const revealed = renderLayouts(charts, { charts: 0, maps: 0 }, [], {
            level: 'left',
            reveals: ['layout:sea'],
        });
        expect(revealed.text()).toContain('Salvage');
    });

    it("SPOILERS-18: a set's reveal holds the counter that totals it", () => {
        const triforce = {
            counters: [{ id: 'shards', label: 'Triforce Shards', max: 8 }],
            collectibles: [
                {
                    id: 'triforce',
                    title: 'Triforce Shards',
                    noun: 'Triforce Shard',
                    counter: 'shards',
                    revealWhen: { flag: 'seen' },
                    entries: [{ id: 's1', name: 'Shard 1' }],
                },
            ],
            inventoryLayouts: [
                { kind: 'counters' as const, id: 'q', title: 'Quest', counters: ['shards'] },
            ],
        };
        const masked = renderLayouts(triforce, { shards: 0 }, [], { level: 'left' });
        expect(masked.text()).not.toContain('Triforce');
        expect(masked.container.querySelector('.sq-upgrade-card.is-unseen')).not.toBeNull();
        expect(renderLayouts(triforce, { shards: 0 }, [], { level: 'all' }).text()).toContain(
            'Triforce Shards',
        );
    });

    /* review fix (ui-polish-notes item 7): an unread counter showed a bare dash, which reads as
     * "none" */
    it('ITEMS-30: says an unread counter is not tracked with the unknown mark, never the words', () => {
        const { container } = renderLayouts(
            {
                ...bottles,
                inventoryLayouts: [
                    { kind: 'counters', id: 'b', title: 'Bottles', counters: ['p1', 'p2'] },
                ],
            },
            { p1: 4 },
        );
        expect([...container.querySelectorAll('.counter-lbl')].map(e => e.textContent)).toEqual([
            'Player 1',
            'Player 2',
        ]);
        expect([...container.querySelectorAll('.counter-val')].map(spokenText)).toEqual([
            '4',
            '[Not tracked]',
        ]);
        /* ITEMS-30: the unknown mark, never the words */
        expect(container.textContent).not.toMatch(/not tracked/i);
    });

    /* ITEMS-14 */
    it("greys a counter's icon while its value isn't read, so the picture doesn't read as a value", () => {
        const { container } = renderLayouts(
            {
                counters: [
                    { id: 'p1', label: 'Player 1', icon: 'one' },
                    { id: 'p2', label: 'Player 2', icon: 'two' },
                ],
                inventoryLayouts: [
                    { kind: 'counters', id: 'b', title: 'Bottles', counters: ['p1', 'p2'] },
                ],
            },
            { p1: 4 },
            [],
            { icons: true },
        );
        const icons = [...container.querySelectorAll('.counter-hd-icon')];
        expect(icons.map(i => [i.getAttribute('src'), i.classList.contains('is-muted')])).toEqual([
            ['/icons/one.webp', false],
            ['/icons/two.webp', true],
        ]);
    });

    /* review fix: a value the pack's format can't show read as "Not tracked" too */
    it('says a value its format cannot show is a pack error, not untracked', () => {
        const { container } = renderLayouts(
            {
                counters: [{ id: 'record', label: 'Record', format: 'duration' }],
                inventoryLayouts: [
                    { kind: 'counters', id: 'r', title: 'Records', counters: ['record'] },
                ],
            },
            { record: 16.5 },
        );
        const value = container.querySelector('.counter-val');
        expect(value?.textContent).toBe('Pack error');
        expect(value?.getAttribute('title')).toBe("record: 16.5 isn't whole milliseconds");
    });

    it('ITEMS-46: says why a value is a pack error on a line at the foot of its card, not only on hover', () => {
        const { container } = renderLayouts(
            {
                counters: [
                    { id: 'record', label: 'Record', format: 'duration' },
                    { id: 'laps', label: 'Laps' },
                ],
                inventoryLayouts: [
                    { kind: 'counters', id: 'r', title: 'Records', counters: ['record', 'laps'] },
                ],
            },
            { record: 16.5, laps: 3 },
        );
        const cards = [...container.querySelectorAll('.sq-upgrade-card')].map(card => [
            [...card.children].map(c => c.className),
            card.querySelector('.counter-pack-reason')?.textContent ?? null,
        ]);
        expect(cards).toEqual([
            [
                ['counter-top-row', 'counter-bottom-row', 'counter-pack-reason'],
                "16.5 isn't whole milliseconds",
            ],
            [['counter-top-row', 'counter-bottom-row'], null],
        ]);
    });

    it('leaves out counters the state lacks when the layout hides missing ones, and the layout once none is left', () => {
        const layout = {
            kind: 'counters' as const,
            id: 'b',
            title: 'Other bottles',
            counters: ['p1', 'p2'],
            hideMissing: true,
        };
        const one = renderLayouts({ ...bottles, inventoryLayouts: [layout] }, { p1: 4 });
        expect([...one.container.querySelectorAll('.counter-lbl')].map(e => e.textContent)).toEqual(
            ['Player 1'],
        );
        const none = renderLayouts({ ...bottles, inventoryLayouts: [layout] }, {});
        expect(none.container.textContent).not.toContain('Other bottles');
    });

    it('shows how many of a counted item is held, only on an owned slot', () => {
        const { container } = renderLayouts(
            {
                items: [
                    { id: 'potion', label: 'Potion', count: 'potions' },
                    { id: 'ether', label: 'Ether', count: 'ethers' },
                    { id: 'sword', label: 'Sword' },
                ],
                counters: [
                    { id: 'potions', label: 'Potions' },
                    { id: 'ethers', label: 'Ethers' },
                ],
                inventoryLayouts: [
                    {
                        kind: 'slotGrid',
                        id: 'pouch',
                        title: 'Pouch',
                        columns: 3,
                        slots: ['potion', 'ether', 'sword'],
                    },
                ],
            },
            { potions: 3, ethers: 2 },
            ['potion', 'sword'],
        );
        expect([...container.querySelectorAll('.slot-count')].map(e => e.textContent)).toEqual([
            '×3',
        ]);
    });

    it("marks an owned, counted item whose count isn't read as unknown", () => {
        const { container } = renderLayouts(
            {
                items: [{ id: 'potion', label: 'Potion', count: 'potions' }],
                counters: [{ id: 'potions', label: 'Potions' }],
                inventoryLayouts: [
                    {
                        kind: 'slotGrid',
                        id: 'pouch',
                        title: 'Pouch',
                        columns: 3,
                        slots: ['potion'],
                    },
                ],
            },
            {},
            ['potion'],
        );
        expect(container.querySelector('.slot-count')?.textContent).toBe('×?');
    });

    describe('a slot grid', () => {
        const swordItem = { id: 'sword', label: 'Sword' };
        const pouchGrid = {
            kind: 'slotGrid' as const,
            id: 'pouch',
            title: 'Pouch',
            columns: 3,
            slots: ['potion', 'sword'],
        };
        const pouch = {
            items: [{ id: 'potion', label: 'Potion' }, swordItem],
            inventoryLayouts: [pouchGrid],
        };
        const slotClasses = (container: HTMLElement) =>
            [...container.querySelectorAll('.mm-mask-slot')].map(e =>
                ['is-owned', 'is-missing', 'is-untracked'].find(c => e.classList.contains(c)),
            );

        it('ITEMS-03: marks a held item with a tick in its detail, not the word', () => {
            const r = renderLayouts(pouch, {}, ['sword']);
            r.click(r.container.querySelectorAll<HTMLElement>('.mm-mask-slot')[1]);
            const mark = r.container.querySelector('.mm-mask-detail .guide-mark.is-done');
            expect(mark?.getAttribute('aria-label')).toBe('Collected');
            expect(r.container.querySelector('.mm-mask-detail .bomber-badge')).toBeNull();
        });

        it('ITEMS-03: shows held and missing items when the inventory is read', () => {
            const r = renderLayouts(pouch, {}, ['sword']);
            expect(slotClasses(r.container)).toEqual(['is-missing', 'is-owned']);
            expect(r.text()).toContain('1/2');
            r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
            const ring = r.container.querySelector('.mm-mask-detail .guide-mark.is-not_done');
            expect(ring?.getAttribute('aria-label')).toBe('Uncollected');
            expect(ring?.classList.contains('is-not_done')).toBe(true);
            expect(r.container.querySelector('.mm-mask-detail')?.textContent).not.toMatch(
                /\b(Found|Not found|Missing|Collected|Uncollected|Not yet|Done)\b/,
            );
            expect(r.container.querySelector('.mm-mask-detail .bomber-badge')).toBeNull();
            expect(r.button('Ask Guide')).toBeDefined();
        });

        describe('ITEMS-106: a tile opens the facts of the list row with its id', () => {
            const listed = (revealWhen?: { flag: string }) => ({
                ...pouch,
                collectibles: [
                    {
                        id: 'gear',
                        title: 'Gear',
                        noun: 'piece of gear',
                        factLabels: 'thing' as const,
                        entries: [
                            {
                                id: 'sword',
                                name: 'Sword',
                                where: 'In the armoury.',
                                needs: [['Fighter']],
                                reward: 'Cuts well.',
                                collectedBy: { flag: 'sword' },
                                ...(revealWhen ? { revealWhen } : {}),
                            },
                        ],
                    },
                ],
            });
            const opened = (cat: ReturnType<typeof listed>, level: SpoilerLevel = 'all') => {
                const view = renderLayouts(cat, {}, ['sword'], { level });
                view.click(view.container.querySelectorAll<HTMLElement>('.mm-mask-slot')[1]);
                return factLines(view.container.querySelector('.mm-mask-detail'));
            };

            it("draws the row's lines under the list's own words", () => {
                expect(opened(listed())).toEqual([
                    ['Where', 'In the armoury.'],
                    ['Who can use it', 'Fighter'],
                    ['What it does', 'Cuts well.'],
                ]);
            });

            it('draws nothing of a row the spoiler level keeps back, and nothing with no row', () => {
                expect(opened(listed({ flag: 'never' }), 'left')).toEqual([]);
                expect(opened({ ...listed(), collectibles: [] })).toEqual([]);
            });
        });

        /* CHAT-10: the question is Mabel's, written from the item's own catalogue entry; the app
         * sends it as a suggestion (app-props.test.ts) */
        it.each([
            ['with a source', 'Shop', 'How do I obtain Potion (Shop) from my current progress?'],
            ['without one', undefined, 'How do I obtain Potion from my current progress?'],
        ])("CHAT-10: a missing item's Ask Guide asks about that item, %s", (_n, source, asked) => {
            const onAsk = vi.fn();
            const items = [{ id: 'potion', label: 'Potion', source }, swordItem];
            const r = renderLayouts({ ...pouch, items }, {}, ['sword'], { onAsk });
            r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
            r.click(r.button('Ask Guide'));
            expect(onAsk).toHaveBeenCalledExactlyOnceWith(asked);
        });

        it('ITEMS-81: a grid that says count: false has no total, its slots drawn as they are', () => {
            const counted = renderLayouts(pouch, {}, ['sword']);
            expect(counted.text()).toMatch(/\d\/\d/);
            const held = {
                ...pouch,
                inventoryLayouts: [{ ...pouchGrid, count: false as const }],
            };
            const r = renderLayouts(held, {}, ['sword']);
            expect(r.text()).not.toMatch(/\d\/\d/);
            expect(r.container.querySelectorAll('.mm-mask-slot')).toHaveLength(2);
            expect(r.container.querySelectorAll('.mm-mask-slot.is-missing')).toHaveLength(
                counted.container.querySelectorAll('.mm-mask-slot.is-missing').length,
            );
        });

        it('ITEMS-19: a pick-one grid has no count, draws the others plain, and marks the one chosen', () => {
            const tee = {
                ...pouch,
                inventoryLayouts: [{ ...pouchGrid, pick: 'one' as const }],
            };
            const r = renderLayouts(tee, {}, ['sword']);
            const slots = [...r.container.querySelectorAll('.mm-mask-slot')];
            expect(slots.map(s => s.classList.contains('is-missing'))).toEqual([false, false]);
            expect(slots.map(s => s.classList.contains('is-picked'))).toEqual([false, true]);
            expect(slots.map(s => s.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
            expect(slots[1]?.getAttribute('title')).toBe('Sword (chosen)');
            expect(r.text()).not.toMatch(/\d\/\d/);
            /* unread, it still says so */
            expect(renderLayouts(tee, {}, null).spoken()).toContain('[Not tracked]');
        });

        it('SPOILERS-08: at level 2 an item not found is a "?" slot with no picture or name, and the count stays the set\'s', () => {
            const r = renderLayouts(pouch, {}, ['sword'], { level: 'left' });
            const unseen = r.container.querySelectorAll('.mm-mask-slot.is-unseen');
            expect(unseen).toHaveLength(1);
            expect(unseen[0]?.getAttribute('aria-label')).toBe('Not seen yet');
            expect(r.text()).not.toContain('Potion');
            expect(slotClasses(r.container)).toEqual([undefined, 'is-owned']);
            expect(r.container.querySelector('.slot-section .sec-kicker')?.textContent).toBe(
                'Pouch1/2',
            );
        });

        it('SPOILERS-08, SPOILERS-13: tapping a "?" slot offers Reveal, and nothing that names it', () => {
            const heard: string[] = [];
            const r = renderLayouts(pouch, {}, ['sword'], {
                level: 'left',
                onReveal: k => heard.push(k),
            });
            r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot.is-unseen') ?? undefined);
            expect(r.text()).not.toContain('Potion');
            r.click(r.button('Reveal'));
            expect(heard).toEqual(['item:potion']);
            /* revealed, the slot is drawn as level 3 draws it */
            const shown = renderLayouts(pouch, {}, ['sword'], {
                level: 'left',
                reveals: ['item:potion'],
            });
            expect(shown.container.querySelector('.mm-mask-slot.is-unseen')).toBeNull();
            expect(slotClasses(shown.container)).toEqual(['is-missing', 'is-owned']);
        });

        it('SPOILERS-08: at level 1 only the found are drawn, then one "?", and the count has no total', () => {
            const r = renderLayouts(pouch, {}, ['sword'], { level: 'found' });
            const slots = [...r.container.querySelectorAll('.mm-mask-slot')];
            expect(slots.map(s => s.getAttribute('title') ?? s.getAttribute('aria-label'))).toEqual(
                [expect.stringContaining('Sword'), 'More to find'],
            );
            expect(r.text()).not.toContain('Potion');
            expect(r.container.querySelector('.slot-section .sec-kicker')?.textContent).toBe(
                'Pouch1 found',
            );
            expect(r.text()).not.toContain('/2');
        });

        it("SPOILERS-05: an unread inventory isn't kept back as not found: unknown keeps its slots", () => {
            for (const level of ['found', 'left'] as const) {
                const r = renderLayouts(pouch, {}, null, { level });
                expect(r.container.querySelector('.is-unseen, .is-more')).toBeNull();
                expect(slotClasses(r.container)).toEqual(['is-untracked', 'is-untracked']);
            }
        });

        it('SPOILERS-18: a grid whose pack reveal doesn\'t hold is one "?" row at level 2 and gone at level 1, until a slot is found', () => {
            const gated = (flags: Record<string, boolean>) => ({
                ...pouch,
                inventoryLayouts: [{ ...pouchGrid, revealWhen: { flag: 'seen' } }],
                flags: Object.keys(flags).map(id => ({ id, label: id })),
            });
            const at = (level: SpoilerLevel, inventory: string[]) =>
                renderLayouts(gated({}), {}, inventory, { level });
            const masked = at('left', []);
            expect(masked.container.querySelector('.mm-mask-slot')).toBeNull();
            expect(masked.text()).not.toContain('Pouch');
            expect(masked.container.querySelector('[data-unseen="layout:pouch"]')).not.toBeNull();
            expect(at('found', []).container.textContent).toBe('');
            /* found one: the grid is the player's own now */
            expect(at('found', ['sword']).text()).toContain('Pouch');
            /* no reveal set: a grid's title is drawn, its slots "?" (SPOILERS-08) */
            expect(renderLayouts(pouch, {}, [], { level: 'left' }).text()).toContain('Pouch');
            expect(at('all', []).text()).toContain('Pouch');
        });

        it("ITEMS-22: hiding items found takes a held slot out of its grid, and the grid's count stays the set's", () => {
            const r = renderLayouts(pouch, {}, ['sword'], { hideFound: true });
            expect(slotClasses(r.container)).toEqual(['is-missing']);
            expect(r.text()).not.toContain('Sword');
            expect(r.container.querySelector('.slot-section .sec-kicker')?.textContent).toBe(
                'Pouch1/2',
            );
            /* with level 2 too, a held slot leaves and a missing one is a "?" */
            const both = renderLayouts(pouch, {}, ['sword'], { hideFound: true, level: 'left' });
            expect(both.container.querySelectorAll('.mm-mask-slot')).toHaveLength(1);
            expect(both.container.querySelector('.mm-mask-slot.is-unseen')).not.toBeNull();
        });

        it('ITEMS-22: a grid with every item found is gone; one unread keeps its slots', () => {
            const all = renderLayouts(pouch, {}, ['sword', 'potion'], { hideFound: true });
            expect(all.container.querySelector('.slot-section')).toBeNull();
            const unread = renderLayouts(pouch, {}, null, { hideFound: true });
            expect(slotClasses(unread.container)).toEqual(['is-untracked', 'is-untracked']);
        });

        it('ITEMS-22: a pick-one grid is choices, not a collection: hiding items found keeps every slot', () => {
            const tee = {
                ...pouch,
                inventoryLayouts: [{ ...pouchGrid, pick: 'one' as const }],
            };
            const r = renderLayouts(tee, {}, ['sword'], { hideFound: true });
            expect(r.container.querySelectorAll('.mm-mask-slot')).toHaveLength(2);
        });

        it("ITEMS-05: brings a tapped item's details into view", () => {
            const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
            try {
                const r = renderLayouts(pouch, {}, ['sword']);
                r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
                expect(scroll.mock.calls).toEqual([[{ block: 'nearest', behavior: 'smooth' }]]);
            } finally {
                scroll.mockRestore();
            }
        });

        it('ITEMS-05, ITEMS-34: heads a detail with its labelled Where line, then its uses, without the summary', () => {
            const guided = {
                ...pouch,
                itemGuide: [
                    {
                        id: 'g_potion',
                        title: 'Potion',
                        item: 'potion',
                        summary: 'Blocks things.',
                        where: 'The shop',
                        uses: ['Blocks arrows', 'Bounces nuts'],
                    },
                ],
            };
            const r = renderLayouts(guided, {}, ['sword']);
            r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
            const detail = r.container.querySelector('.mm-mask-detail');
            /* a pack on the older fields, a where sentence and uses, gets the labelled line */
            expect(factLines(detail)).toEqual([['Where', 'The shop']]);
            expect(detail?.querySelector('.facts ~ .entry-uses')).not.toBeNull();
            expect(
                [...(detail?.querySelectorAll('.entry-uses li') ?? [])].map(li => li.textContent),
            ).toEqual(['Blocks arrows', 'Bounces nuts']);
            expect(detail?.textContent).not.toContain('Blocks things.');
        });

        it("shows what a tapped item does and where it's found, from the guide's Ref entry", () => {
            const entry = (id: string, extra = {}) => ({
                id,
                title: id,
                item: id,
                summary: `${id} does things.`,
                notes: [`${id} is in a chest.`],
                ...extra,
            });
            const routed: string[] = [];
            const pin = {
                id: 'chest_1',
                label: 'Chest',
                world: [0, 0, 0] as [number, number, number],
            };
            const r = renderLayouts(
                {
                    ...pouch,
                    reference: [
                        {
                            id: 'gear',
                            title: 'Gear',
                            entries: [
                                entry('potion', { needs: ['sword'], pinId: 'chest_1' }),
                                entry('sword', { revealWhen: { flag: 'met_smith' } }),
                            ],
                        },
                    ],
                },
                {},
                ['sword'],
                {
                    guide: stubGuide({
                        pinHere: id => (id === 'chest_1' ? pin : null),
                        routeTo: lm => routed.push(lm.id),
                    }),
                },
            );
            const slot = (i: number) =>
                r.container.querySelectorAll<HTMLElement>('.mm-mask-slot')[i];
            r.click(slot(0));
            expect(r.text()).toContain('potion does things.');
            expect(r.text()).toContain('potion is in a chest.');
            /* its needs, and the pin to route to, as Ref showed them */
            expect(r.container.querySelector('.guide-need')?.textContent).toContain('sword');
            r.click(r.button(/Show on map/));
            expect(routed).toEqual(['chest_1']);
            r.click(slot(1));
            /* its entry isn't revealed yet (the flag is unread): nothing of it shows */
            expect(r.text()).not.toContain('sword does things.');
        });

        it("shows an item guide entry, the pack's place for item text outside Ref", () => {
            const r = renderLayouts(
                {
                    ...pouch,
                    itemGuide: [
                        { id: 'sword', title: 'Sword', item: 'sword', summary: 'Cuts grass.' },
                    ],
                },
                {},
                ['sword'],
            );
            r.click(r.container.querySelectorAll<HTMLElement>('.mm-mask-slot')[1]);
            expect(r.text()).toContain('Cuts grass.');
        });

        /* fail-loud: unknown is not false. An unread inventory (a menu) isn't an empty one */
        it("shows every slot not tracked, never missing, when the inventory isn't read", () => {
            const r = renderLayouts(pouch, {}, null);
            expect(slotClasses(r.container)).toEqual(['is-untracked', 'is-untracked']);
            expect(r.spoken()).toContain('[Not tracked]');
            expect(r.text()).not.toContain('0/2');
            r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
            expect(
                r.container
                    .querySelector('.mm-mask-detail [role="img"]')
                    ?.getAttribute('aria-label'),
            ).toBe('Not tracked');
            expect(r.button('Ask Guide')).toBeUndefined();
        });
    });

    describe('a slot grid with an upgrade chain', () => {
        const camera = (shown: GameState) =>
            render(
                <InventoryLayouts
                    catalogue={
                        packData({
                            items: [
                                { id: 'picto', label: 'Picto Box' },
                                { id: 'deluxe', label: 'Deluxe Picto Box' },
                                { id: 'shield', label: 'Shield' },
                            ],
                            inventoryLayouts: [
                                {
                                    kind: 'slotGrid',
                                    id: 'gear',
                                    title: 'Gear',
                                    columns: 3,
                                    slots: [{ chain: ['picto', 'deluxe'] }, 'shield'],
                                },
                            ],
                        }).catalogue
                    }
                    state={shown}
                    iconUrl={() => null}
                    onAsk={noop}
                    onOpenCounter={noop}
                    hideFound={false}
                    guide={stubGuide()}
                    checklistSets={new Set()}
                />,
            );
        const drawn = (container: HTMLElement) =>
            [...container.querySelectorAll('.mm-mask-slot')].map(e => [
                e.getAttribute('title'),
                ['is-owned', 'is-missing', 'is-untracked'].find(c => e.classList.contains(c)),
            ]);
        const header = (container: HTMLElement) =>
            spokenText(
                container.querySelector('.sec-kicker > :last-child') ?? document.createElement('i'),
            );

        it('ITEMS-23: draws one slot, the latest stage held, counted once', () => {
            const r = camera(state({ inventory: ['picto', 'deluxe'] }));
            expect(drawn(r.container)).toEqual([
                ['Deluxe Picto Box', 'is-owned'],
                ['Shield', 'is-missing'],
            ]);
            expect(header(r.container)).toBe('1/2');
            r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
            expect(r.container.querySelector('.mm-mask-detail strong')?.textContent).toBe(
                'Deluxe Picto Box',
            );
        });

        it('ITEMS-23: draws the first stage, greyed, when none is held', () => {
            const r = camera(state({ inventory: ['shield'] }));
            expect(drawn(r.container)).toEqual([
                ['Picto Box', 'is-missing'],
                ['Shield', 'is-owned'],
            ]);
            expect(header(r.container)).toBe('1/2');
        });

        it("ITEMS-24: draws the first stage not tracked, once, while the inventory isn't read", () => {
            const { inventory: _unread, ...unread } = state();
            const r = camera(unread);
            expect(drawn(r.container)).toEqual([
                ['Picto Box (not tracked)', 'is-untracked'],
                ['Shield (not tracked)', 'is-untracked'],
            ]);
            expect(header(r.container)).toBe('[Not tracked]');
        });

        it('ITEMS-24: a held stage that may stand for an unread later one is not tracked, but counted held', () => {
            const r = camera(state({ inventory: ['picto'], inventoryUnread: ['deluxe'] }));
            expect(drawn(r.container)).toEqual([
                ['Picto Box (not tracked)', 'is-untracked'],
                ['Shield', 'is-missing'],
            ]);
            expect(header(r.container)).toBe('1/2');
        });

        it('ITEMS-25: an item the pack does not read is not tracked, never greyed as missing, and outside the count', () => {
            const r = camera(state({ inventory: ['deluxe'], inventoryUnread: ['shield'] }));
            expect(drawn(r.container)).toEqual([
                ['Deluxe Picto Box', 'is-owned'],
                ['Shield (not tracked)', 'is-untracked'],
            ]);
            expect(header(r.container)).toBe('1/1 · 1 [Not tracked]');
        });
    });

    describe('a slot grid with per-level slots', () => {
        const weaponsUi = (
            inventory: string[] | undefined,
            flags: Record<string, boolean>,
            locationId: string,
        ) => (
            <InventoryLayouts
                catalogue={
                    packData({
                        items: [
                            { id: 'gun', label: 'Gun' },
                            { id: 'spinner', label: 'Spinner' },
                            { id: 'starburst', label: 'Starburst' },
                        ],
                        inventoryLayouts: [
                            {
                                kind: 'slotGrid',
                                id: 'arms',
                                title: 'Arms',
                                columns: 3,
                                slots: [
                                    'gun',
                                    { id: 'spinner', when: { at: 'greece' } },
                                    {
                                        id: 'starburst',
                                        when: { all: [{ at: 'java' }, { flag: 'loaded' }] },
                                    },
                                ],
                            },
                        ],
                    }).catalogue
                }
                state={state({ inventory, flags, locationId })}
                iconUrl={() => null}
                onAsk={noop}
                onOpenCounter={noop}
                hideFound={false}
                guide={stubGuide()}
                checklistSets={new Set()}
            />
        );
        const weapons = (...args: Parameters<typeof weaponsUi>) => render(weaponsUi(...args));
        const drawn = (container: HTMLElement) =>
            [...container.querySelectorAll('.mm-mask-slot')].map(e => [
                e.getAttribute('title'),
                ['is-owned', 'is-missing', 'is-untracked'].find(c => e.classList.contains(c)),
            ]);
        const header = (container: HTMLElement) =>
            spokenText(
                container.querySelector('.sec-kicker > :last-child') ?? document.createElement('i'),
            );

        it('draws only the slots that apply here, and counts only those', () => {
            const r = weapons(['gun'], { loaded: true }, 'greece');
            expect(drawn(r.container)).toEqual([
                ['Gun', 'is-owned'],
                ['Spinner', 'is-missing'],
            ]);
            expect(header(r.container)).toBe('1/2');
        });

        /* fail-loud: a slot not known to apply is drawn not tracked, never missing nor hidden,
         * and kept out of a total it may not belong to */
        it('draws a slot whose level check is unknown as not tracked, outside the count', () => {
            const r = weapons(['gun'], {}, 'java');
            expect(drawn(r.container)).toEqual([
                ['Gun', 'is-owned'],
                ['Starburst (not tracked)', 'is-untracked'],
            ]);
            expect(header(r.container)).toBe('1/1 · 1 [Not tracked]');
            r.click(r.container.querySelectorAll<HTMLElement>('.mm-mask-slot')[1]);
            expect(
                r.container
                    .querySelector('.mm-mask-detail [role="img"]')
                    ?.getAttribute('aria-label'),
            ).toBe('Not tracked');
        });

        /* #328: with no inventory read at all, nothing is drawn as carried */
        it('ITEMS-54: draws every slot not tracked, none held, when no inventory is read', () => {
            const r = render(weaponsUi(undefined, {}, 'java'));
            /* the exact cells: Spinner's `when` is definitely unmet at java, so it is left out */
            expect(drawn(r.container)).toEqual([
                ['Gun (not tracked)', 'is-untracked'],
                ['Starburst (not tracked)', 'is-untracked'],
            ]);
        });

        it("deselects a slot that stops applying, so its detail doesn't reopen on return", () => {
            const r = weapons(['gun'], {}, 'greece');
            r.click(r.container.querySelectorAll<HTMLElement>('.mm-mask-slot')[1]);
            expect(r.container.querySelector('.mm-mask-detail strong')?.textContent).toBe(
                'Spinner',
            );
            r.rerender(weaponsUi(['gun'], {}, 'java'));
            expect(r.container.querySelector('.mm-mask-detail')).toBeNull();
            r.rerender(weaponsUi(['gun'], {}, 'greece'));
            expect(drawn(r.container).map(([title]) => title)).toContain('Spinner');
            expect(r.container.querySelector('.mm-mask-detail')).toBeNull();
        });

        it('leaves the grid out when none of its slots apply, and draws it where one does', () => {
            const alien = (locationId: string) =>
                render(
                    <InventoryLayouts
                        catalogue={
                            packData({
                                items: [{ id: 'spinner', label: 'Spinner' }],
                                inventoryLayouts: [
                                    {
                                        kind: 'slotGrid',
                                        id: 'alien',
                                        title: 'Alien weapon',
                                        columns: 1,
                                        slots: [{ id: 'spinner', when: { at: 'greece' } }],
                                    },
                                ],
                            }).catalogue
                        }
                        state={state({ locationId })}
                        iconUrl={() => null}
                        onAsk={noop}
                        onOpenCounter={noop}
                        guide={stubGuide()}
                        checklistSets={new Set()}
                        hideFound={false}
                    />,
                );
            expect(alien('comet').text()).not.toContain('Alien weapon');
            expect(alien('greece').text()).toContain('Alien weapon');
        });
    });
});

describe('SPOILERS-43: an Items reveal on a mission resolves it', () => {
    const missions = [
        { id: 'rescue', title: 'Rescue', group: 'main' as const, done: { flag: 'rescued' } },
    ];
    const row = (mission: string) => ({
        counters: [{ id: 'charts', label: 'Charts' }],
        missions,
        inventoryLayouts: [
            {
                kind: 'counters' as const,
                id: 'sea',
                title: 'Salvage',
                counters: ['charts'],
                revealWhen: { mission },
            },
        ],
    });
    const slot = (mission: string) => ({
        items: [{ id: 'sword', label: 'Sword', revealWhen: { mission } }],
        missions,
        inventoryLayouts: [
            {
                kind: 'slotGrid' as const,
                id: 'pouch',
                title: 'Pouch',
                columns: 3,
                slots: ['sword'],
            },
        ],
    });

    it('a counters row is drawn once the mission is done, and stays a "?" until then', () => {
        const at = (flags: Record<string, boolean>, mission = 'rescue') =>
            renderLayouts(row(mission), { charts: 0 }, [], { level: 'left', flags });
        expect(at({ rescued: true }).text()).toContain('Salvage');
        expect(at({ rescued: false }).text()).not.toContain('Salvage');
        expect(
            at({ rescued: false }).container.querySelector('[data-unseen="layout:sea"]'),
        ).not.toBeNull();
        /* a mission the pack doesn't have is unknown, never met */
        expect(at({ rescued: true }, 'nope').text()).not.toContain('Salvage');
    });

    it('an item slot is drawn once the mission is done, and stays a "?" until then', () => {
        const at = (flags: Record<string, boolean>, mission = 'rescue') =>
            renderLayouts(slot(mission), {}, [], { level: 'left', flags });
        expect(at({ rescued: true }).text()).toContain('Sword');
        expect(at({ rescued: false }).text()).not.toContain('Sword');
        expect(
            at({ rescued: false }).container.querySelector('.mm-mask-slot.is-unseen'),
        ).not.toBeNull();
        expect(at({ rescued: true }, 'nope').text()).not.toContain('Sword');
    });

    it('a slot grid\'s own reveal is drawn once the mission is done, and stays a "?" until then', () => {
        const grid = (mission: string) => ({
            items: [{ id: 'sword', label: 'Sword' }],
            missions,
            inventoryLayouts: [
                {
                    kind: 'slotGrid' as const,
                    id: 'pouch',
                    title: 'Pouch',
                    columns: 3,
                    slots: ['sword'],
                    revealWhen: { mission },
                },
            ],
        });
        const at = (flags: Record<string, boolean>, mission = 'rescue') =>
            renderLayouts(grid(mission), {}, [], { level: 'left', flags });
        expect(at({ rescued: true }).text()).toContain('Pouch');
        expect(at({ rescued: false }).text()).not.toContain('Pouch');
        expect(
            at({ rescued: false }).container.querySelector('[data-unseen="layout:pouch"]'),
        ).not.toBeNull();
        expect(at({ rescued: true }, 'nope').text()).not.toContain('Pouch');
    });
});

describe('ITEMS-41: a counter card opens the checklist it names', () => {
    it('opens the set it names, and the set it totals, by their loaded checklist', () => {
        const opened: string[] = [];
        const { container } = render(
            underSpoilers(
                <InventoryLayouts
                    catalogue={
                        packData({
                            counters: [
                                { id: 'explored', label: 'Rooms', max: 9 },
                                {
                                    id: 'here',
                                    label: 'Rooms here',
                                    max: 3,
                                    opens: { checklist: 'rooms' },
                                },
                                { id: 'gold', label: 'Gold' },
                            ],
                            collectibles: [
                                {
                                    id: 'rooms',
                                    title: 'Rooms',
                                    noun: 'Room',
                                    counter: 'explored',
                                    entries: [],
                                },
                            ],
                            inventoryLayouts: [
                                {
                                    kind: 'counters',
                                    id: 'c',
                                    title: 'Castle',
                                    counters: ['explored', 'here', 'gold'],
                                },
                            ],
                        }).catalogue
                    }
                    state={state({ counters: { explored: 3, here: 1, gold: 5 } })}
                    iconUrl={() => null}
                    onAsk={noop}
                    onOpenCounter={id => opened.push(id)}
                    guide={stubGuide()}
                    checklistSets={new Set(['rooms'])}
                    hideFound={false}
                />,
                scopeAt('all'),
            ),
        );
        const buttons = [
            ...container.querySelectorAll<HTMLButtonElement>('button.sq-upgrade-card'),
        ];
        expect(buttons.map(b => b.getAttribute('aria-label'))).toEqual([
            'Rooms checklist',
            'Rooms here checklist',
        ]);
        buttons.forEach(b => b.click());
        expect(opened).toEqual(['explored', 'here']);
    });

    /* ITEMS-46: the button's aria-label names it, which hides the text inside it */
    it('ITEMS-46: a card that opens a checklist is described by its Pack error and why, and only that card', () => {
        const { container } = render(
            underSpoilers(
                <InventoryLayouts
                    catalogue={
                        packData({
                            counters: [
                                { id: 'best', label: 'Best', format: 'duration' },
                                { id: 'rooms', label: 'Rooms', max: 9 },
                                { id: 'share', label: 'Share', format: 'percent', max: 'cap' },
                            ],
                            collectibles: [
                                {
                                    id: 'r',
                                    title: 'Rooms',
                                    noun: 'Room',
                                    counter: 'rooms',
                                    entries: [],
                                },
                                {
                                    id: 'b',
                                    title: 'Bests',
                                    noun: 'Best',
                                    counter: 'best',
                                    entries: [],
                                },
                                {
                                    id: 's',
                                    title: 'Shares',
                                    noun: 'Share',
                                    counter: 'share',
                                    entries: [],
                                },
                            ],
                            inventoryLayouts: [
                                {
                                    kind: 'counters',
                                    id: 'c',
                                    title: 'Castle',
                                    counters: ['best', 'rooms', 'share'],
                                },
                            ],
                        }).catalogue
                    }
                    state={state({ counters: { best: 1.5, rooms: 3, share: 2, cap: -4 } })}
                    iconUrl={() => null}
                    onAsk={noop}
                    onOpenCounter={noop}
                    guide={stubGuide()}
                    checklistSets={new Set(['r', 'b', 's'])}
                    hideFound={false}
                />,
                scopeAt('all'),
            ),
        );
        const buttons = [
            ...container.querySelectorAll<HTMLButtonElement>('button.sq-upgrade-card'),
        ];
        expect(
            buttons.map(b => [b.getAttribute('aria-label'), spokenDescription(b, container)]),
        ).toEqual([
            ['Best checklist', "Pack error 1.5 isn't whole milliseconds"],
            ['Rooms checklist', null],
            /* each card is described by its own fault, not the first card's */
            ['Share checklist', "Pack error a total of -4 can't give a percent"],
        ]);
    });
});
