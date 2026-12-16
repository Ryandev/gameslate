import type { GameState } from '@gameslate/sdk';
import { stubGuide } from '../testing/guide.js';
import { describe, expect, it, vi } from 'vitest';
import { render, spokenText } from '../testing/render.js';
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
        hideNotFound = false,
        hideFound = false,
        icons = false,
        onAsk = noop,
    } = {},
) {
    const { inventory: _unread, ...unread } = state({ counters });
    return render(
        <InventoryLayouts
            catalogue={packData(catalogue).catalogue}
            state={inventory === null ? unread : state({ counters, inventory })}
            iconUrl={id => (icons && id ? `/icons/${id}.webp` : null)}
            onAsk={onAsk}
            onOpenCounter={noop}
            guide={guide}
            checklistSets={new Set()}
            hideNotFound={hideNotFound}
            hideFound={hideFound}
        />,
    );
}

const bottles = {
    counters: [
        { id: 'p1', label: 'Player 1' },
        { id: 'p2', label: 'Player 2' },
    ],
};

describe('InventoryLayouts', () => {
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
        const pouch = {
            items: [
                { id: 'potion', label: 'Potion' },
                { id: 'sword', label: 'Sword' },
            ],
            inventoryLayouts: [
                {
                    kind: 'slotGrid' as const,
                    id: 'pouch',
                    title: 'Pouch',
                    columns: 3,
                    slots: ['potion', 'sword'],
                },
            ],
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

        /* CHAT-10: the question is GameSlate's, written from the item's own catalogue entry; the app
         * sends it as a suggestion (app-props.test.ts) */
        it.each([
            ['with a source', 'Shop', 'How do I obtain Potion (Shop) from my current progress?'],
            ['without one', undefined, 'How do I obtain Potion from my current progress?'],
        ])("CHAT-10: a missing item's Ask Guide asks about that item, %s", (_n, source, asked) => {
            const onAsk = vi.fn();
            const items = [{ id: 'potion', label: 'Potion', source }, pouch.items[1]];
            const r = renderLayouts({ ...pouch, items }, {}, ['sword'], { onAsk });
            r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
            r.click(r.button('Ask Guide'));
            expect(onAsk).toHaveBeenCalledExactlyOnceWith(asked);
        });

        it('ITEMS-19: a pick-one grid has no count, draws the others plain, and marks the one chosen', () => {
            const tee = {
                ...pouch,
                inventoryLayouts: [{ ...pouch.inventoryLayouts[0], pick: 'one' as const }],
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

        it('ITEMS-12: hiding items not found yet draws an empty slot with no picture, name or detail', () => {
            const r = renderLayouts(pouch, {}, ['sword'], { hideNotFound: true });
            const blanks = r.container.querySelectorAll('.mm-mask-slot.is-blank');
            expect(blanks).toHaveLength(1);
            expect(blanks[0]?.tagName).toBe('SPAN');
            expect(blanks[0]?.getAttribute('aria-label')).toBe('Missing');
            expect(r.text()).not.toContain('Potion');
            expect(slotClasses(r.container)).toEqual([undefined, 'is-owned']);
        });

        it("ITEMS-12: an unread inventory isn't hidden as not found: unknown keeps its slot", () => {
            const r = renderLayouts(pouch, {}, null, { hideNotFound: true });
            expect(r.container.querySelector('.mm-mask-slot.is-blank')).toBeNull();
            expect(slotClasses(r.container)).toEqual(['is-untracked', 'is-untracked']);
        });

        it("ITEMS-22: hiding items found takes a held slot out of its grid, and the grid's count stays the set's", () => {
            const r = renderLayouts(pouch, {}, ['sword'], { hideFound: true });
            expect(slotClasses(r.container)).toEqual(['is-missing']);
            expect(r.text()).not.toContain('Sword');
            expect(r.container.querySelector('.slot-section .sec-kicker')?.textContent).toBe(
                'Pouch1/2',
            );
            /* with both options, a held slot leaves and a missing one is an empty slot */
            const both = renderLayouts(pouch, {}, ['sword'], {
                hideFound: true,
                hideNotFound: true,
            });
            expect(both.container.querySelectorAll('.mm-mask-slot')).toHaveLength(1);
            expect(both.container.querySelector('.mm-mask-slot.is-blank')).not.toBeNull();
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
                inventoryLayouts: [{ ...pouch.inventoryLayouts[0], pick: 'one' as const }],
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
                    hideNotFound={false}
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
            inventory: string[],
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
                hideNotFound={false}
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
                        hideNotFound={false}
                        hideFound={false}
                    />,
                );
            expect(alien('comet').text()).not.toContain('Alien weapon');
            expect(alien('greece').text()).toContain('Alien weapon');
        });
    });
});
