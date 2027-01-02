import fs from 'node:fs';
import path from 'node:path';
import type { ReactNode } from 'react';
import { RebuildNotice } from './RebuildNotice.js';
import { stubGuide } from '../testing/guide.js';
import type { GameState, PackData } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { inventoryCountersFor } from '../inventoryCounters.js';
import { packData, state } from '../testing/fixtures.js';
import { render, spokenDescription, spokenText } from '../testing/render.js';
import type { Vital } from '../vitals.js';
import { InventoryPanel } from './InventoryPanel.js';
import { EVERYTHING_SCOPE, type SpoilerScope } from '../spoilers/spoiler-scope.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

const noop = () => undefined;
/* a pack whose slot grid shows the sword, so the equipment list leaves it out */
const swordGrid = packData({
    items: [{ id: 'sword', label: 'Sword' }],
    inventoryLayouts: [{ kind: 'slotGrid', id: 'kit', title: 'Kit', columns: 4, slots: ['sword'] }],
});

/* the panel with its props, `more` for what a test changes */
function panel(
    sortedItems: string[] | undefined,
    pack?: PackData,
    more: {
        vitals?: Vital[];
        contextLabel?: string;
        optionsOpen?: boolean;
        icons?: Set<string>;
        imageExt?: 'webp' | 'png';
        packLoading?: boolean;
        gameState?: GameState | null;
        showFieldManual?: boolean;
        rebuildNotice?: ReactNode;
    } = {},
) {
    return (
        <InventoryPanel
            titleStrip={null}
            rebuildNotice={more.rebuildNotice}
            openPanelOptions={more.optionsOpen === true ? 'inventory' : null}
            setOpenPanelOptions={noop}
            pack={pack}
            packLoading={more.packLoading ?? false}
            gameId="game"
            gameState={more.gameState === undefined ? state() : more.gameState}
            manifest={null}
            localIcons={more.icons ?? new Set()}
            localImageExt={more.imageExt ?? 'webp'}
            guide={stubGuide()}
            checklistSets={new Set()}
            options={{
                showCounters: false,
                showEquipment: true,
                equippedFirst: false,
                hideFound: false,
                ...(more.showFieldManual === undefined
                    ? {}
                    : { showFieldManual: more.showFieldManual }),
            }}
            onChangeOptions={noop}
            contextLabel={more.contextLabel ?? ''}
            vitals={more.vitals ?? []}
            counters={[]}
            sortedItems={sortedItems}
            onOpenSheet={noop}
            onAsk={noop}
        />
    );
}

function renderEquipment(
    sortedItems: string[] | undefined,
    pack?: PackData,
    more?: Parameters<typeof panel>[2],
) {
    const { container } = render(panel(sortedItems, pack, more));
    const kicker = [...container.querySelectorAll('.sec-kicker')].find(
        k => k.firstElementChild?.textContent === 'Gear',
    );
    const section = kicker?.parentElement;
    return {
        count: kicker?.lastElementChild ? spokenText(kicker.lastElementChild) : undefined,
        note: section?.querySelector('.empty-note')?.textContent,
        items: [...(section?.querySelectorAll('.item-cell') ?? [])].map(e => e.textContent),
    };
}

describe('InventoryPanel equipment list', () => {
    /* Why: Doom's pictures were built as PNG (mabelguide-idtech1#9) while the list asked for .webp */
    it("ITEMS-47: draws a built picture in the game's own image format", () => {
        const src = (imageExt: 'webp' | 'png') =>
            render(panel(['sword'], undefined, { icons: new Set(['sword']), imageExt }))
                .container.querySelector('.item-cell img')
                ?.getAttribute('src');
        expect(src('png')).toBe('/local-assets/game/icons/sword.png');
        expect(src('webp')).toBe('/local-assets/game/icons/sword.webp');
    });

    /* fail-loud: unknown is not false. An unread inventory isn't "no equipment" */
    it('ITEMS-01: heads the page with health and magic, and names no place (the map does)', () => {
        const { container } = render(
            panel([], undefined, {
                vitals: [{ role: 'health', label: 'Health', pct: 40 }],
                contextLabel: 'Adult',
            }),
        );
        const body = container.querySelector('.p-body');
        expect(body?.firstElementChild?.className).toBe('vitals-strip');
        expect(body?.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('40');
        /* the age or form sits in the meters' card, not as a heading of its own */
        expect(body?.querySelector('.vitals-strip .vital-context')?.textContent).toBe('Adult');
        expect(body?.querySelector('.sec-kicker')?.textContent).not.toBe('Adult');
    });

    it("says Not tracked while the game's inventory isn't read", () => {
        expect(renderEquipment(undefined)).toEqual({
            count: '[Not tracked]',
            note: "The game isn't reporting its items right now.",
            items: [],
        });
    });

    it('ITEMS-18: heads the list "Gear", and its option says the same', () => {
        const { container } = render(panel([], undefined, { optionsOpen: true }));
        const heads = [...container.querySelectorAll('.sec-kicker')].map(
            k => k.firstElementChild?.textContent,
        );
        expect(heads).toContain('Gear');
        expect(container.textContent).not.toMatch(/Equipment & items/i);
        const options = [...container.querySelectorAll('.opt-row-btn > span:first-child')].map(
            l => l.textContent,
        );
        expect(options).toContain('Gear');
    });

    it('ITEMS-22, SPOILERS-01: offers hiding items found on a game with a checklist and no slot grid; not found is the spoiler level', () => {
        const checklistOnly = packData({
            collectibles: [{ id: 'jars', title: 'Jars', noun: 'jar' }],
        });
        const optionLabels = (pack?: PackData) =>
            [
                ...render(panel([], pack, { optionsOpen: true })).container.querySelectorAll(
                    '.opt-row-btn > span:first-child',
                ),
            ].map(l => l.textContent);
        expect(optionLabels(checklistOnly)).toContain('Hide items found');
        expect(optionLabels(swordGrid)).toContain('Hide items found');
        expect(optionLabels(swordGrid)).not.toContain('Hide items not found yet');
        expect(optionLabels(undefined)).not.toContain('Hide items found');
    });

    it('says it holds nothing when the inventory is read and empty', () => {
        expect(renderEquipment([])).toEqual({
            count: '0 Items',
            note: 'No gear recorded yet.',
            items: [],
        });
    });

    /* Why: #328, a full inventory ended in "Gear: 0 items / No gear recorded yet." */
    it('ITEMS-53: leaves an empty Gear list out when the pack draws its own inventory', () => {
        expect(renderEquipment([], swordGrid)).toEqual({
            count: undefined,
            note: undefined,
            items: [],
        });
        /* empty once the grid's own items are left out */
        expect(renderEquipment(['sword'], swordGrid).count).toBeUndefined();
        /* a pack with no inventory layouts, and an unread list, still say so */
        expect(renderEquipment([], packData({})).note).toBe('No gear recorded yet.');
        expect(renderEquipment(undefined, swordGrid).count).toBe('[Not tracked]');
    });

    /* Why: #997 item 2, a plugin that lists no items said something was wrong */
    it('ITEMS-100: leaves Gear out when the pack lists no items and no inventory is read', () => {
        expect(renderEquipment(undefined, packData({ items: [] }))).toEqual({
            count: undefined,
            note: undefined,
            items: [],
        });
        /* the pack lists items and gets none, or has not loaded: the line stays */
        expect(renderEquipment(undefined, swordGrid).note).toBe(
            "The game isn't reporting its items right now.",
        );
        expect(renderEquipment(undefined, undefined).note).toBe(
            "The game isn't reporting its items right now.",
        );
    });

    /* the pack draws nothing of its own when the subscreen is off or no game state is read, so an
     * empty Gear list is the only thing on the page and keeps saying so */
    it('ITEMS-53: keeps an empty Gear list when the subscreen is off', () => {
        expect(renderEquipment([], swordGrid, { showFieldManual: false })).toEqual({
            count: '0 Items',
            note: 'No gear recorded yet.',
            items: [],
        });
    });

    it('ITEMS-53: keeps an empty Gear list when no game state is read', () => {
        expect(renderEquipment([], swordGrid, { gameState: null })).toEqual({
            count: '0 Items',
            note: 'No gear recorded yet.',
            items: [],
        });
    });

    it("leaves out items a pack's slot grid shows, and stays Not tracked when unread", () => {
        expect(renderEquipment(['sword', 'bow'], swordGrid)).toMatchObject({
            count: '1 Items',
            items: ['Bow'],
        });
        expect(renderEquipment(undefined, swordGrid).count).toBe('[Not tracked]');
    });
});

/*
 * The key and token row, from two made-up packs shaped like the Zelda ports' (a dungeon game with
 * one collectible counter, and one with a second): what each cell shows is the pack's data.
 */
const zeldaCounters = [
    { id: 'smallKeys', label: 'Small Keys', icon: 'small_key', role: 'keys' as const },
    { id: 'skulltulas', label: 'Gold Skulltulas', icon: 'gold_skulltula', max: 100 },
    { id: 'strayFairies', label: 'Stray Fairies', max: 15 },
    { id: 'rupees', label: 'Rupees' },
];
const bossKey = {
    kind: 'held' as const,
    id: 'boss_key',
    label: 'Boss Key',
    icon: 'boss_key',
    held: { flag: 'has_boss_key' },
};
const oneTokenPack = packData({
    counters: zeldaCounters,
    collectibles: [
        {
            id: 'gold_skulltulas',
            title: 'Gold Skulltulas',
            noun: 'Gold Skulltula',
            icon: 'gold_skulltula',
            counter: 'skulltulas',
            entries: [],
        },
    ],
    counterRow: [
        { kind: 'count', counter: 'smallKeys', label: 'Small Key' },
        bossKey,
        { kind: 'count', counter: 'skulltulas', label: 'Skulltulas' },
    ],
});
const twoTokenPack = packData({
    counters: zeldaCounters,
    counterRow: [
        { kind: 'count', counter: 'smallKeys', label: 'Small Key' },
        bossKey,
        { kind: 'count', counter: 'skulltulas', label: 'Skulltulas' },
        { kind: 'count', counter: 'strayFairies' },
    ],
});

function mountCounterRow(
    pack: PackData,
    gameState: GameState,
    loaded: ReadonlySet<string>,
    { scope, imageExt = 'webp' }: { scope: SpoilerScope; imageExt?: 'webp' | 'png' },
) {
    return render(
        underSpoilers(
            <InventoryPanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={noop}
                pack={pack}
                packLoading={false}
                gameId="game"
                gameState={gameState}
                manifest={null}
                localIcons={new Set(['small_key', 'boss_key', 'gold_skulltula'])}
                localImageExt={imageExt}
                guide={stubGuide()}
                checklistSets={loaded}
                options={{
                    showCounters: true,
                    showEquipment: false,
                    equippedFirst: false,
                    hideFound: false,
                }}
                onChangeOptions={noop}
                contextLabel=""
                vitals={[]}
                counters={inventoryCountersFor(pack.catalogue, gameState)}
                sortedItems={gameState.inventory}
                onOpenSheet={noop}
                onAsk={noop}
            />,
            scope,
        ),
    ).container;
}

function renderCounterRow(
    pack: PackData,
    gameState: GameState,
    loaded: ReadonlySet<string> = new Set(pack.catalogue.collectibles.map(c => c.id)),
    scope: SpoilerScope = EVERYTHING_SCOPE,
) {
    const container = mountCounterRow(pack, gameState, loaded, { scope });
    return [...container.querySelectorAll('.counters-grid .counter-cell')].map(cell => [
        cell.querySelector('.counter-val')?.textContent,
        cell.querySelector('.counter-lbl')?.textContent,
        cell.querySelector('.counter-val')?.classList.contains('is-muted'),
        cell.querySelector('img')?.getAttribute('src')?.replace('/local-assets/game/icons/', ''),
        cell.getAttribute('aria-label'),
    ]);
}

describe('InventoryPanel key and token row', () => {
    const icon = (id: string) => `${id}.webp`;
    const read = (over: Partial<GameState>) => state({ inventory: [], ...over });

    it("ITEMS-47: a counter's picture in the game's own image format", () => {
        const gs = read({ counters: { smallKeys: 2, skulltulas: 0, rupees: 0 } });
        const loaded = new Set(oneTokenPack.catalogue.collectibles.map(c => c.id));
        const row = mountCounterRow(oneTokenPack, gs, loaded, {
            scope: EVERYTHING_SCOPE,
            imageExt: 'png',
        });
        expect(row.querySelector('.counters-grid .counter-cell img')?.getAttribute('src')).toBe(
            '/local-assets/game/icons/small_key.png',
        );
    });
    const { inventory: _unread, ...title } = state();

    it.each<[string, PackData, GameState, unknown[]]>([
        [
            'a dungeon, boss key held',
            oneTokenPack,
            read({
                counters: { smallKeys: 2, skulltulas: 24, rupees: 185 },
                flags: { has_boss_key: true },
            }),
            [
                ['02', 'Small Key', false, icon('small_key'), null],
                ['Yes', 'Boss Key', false, icon('boss_key'), null],
                ['24', 'Skulltulas', false, icon('gold_skulltula'), 'Gold Skulltula checklist'],
            ],
        ],
        [
            'no keys, no boss key, no tokens: muted',
            oneTokenPack,
            read({
                counters: { smallKeys: 0, skulltulas: 0, rupees: 0 },
                flags: { has_boss_key: false },
            }),
            [
                ['00', 'Small Key', true, icon('small_key'), null],
                ['No', 'Boss Key', true, icon('boss_key'), null],
                ['00', 'Skulltulas', true, icon('gold_skulltula'), 'Gold Skulltula checklist'],
            ],
        ],
        [
            'the second game outside a Spider House: no Skulltulas cell',
            twoTokenPack,
            read({
                counters: { smallKeys: 1, strayFairies: 7, rupees: 95 },
                flags: { has_boss_key: false },
            }),
            [
                ['01', 'Small Key', false, icon('small_key'), null],
                ['No', 'Boss Key', true, icon('boss_key'), null],
                ['07', 'Stray Fairies', false, undefined, null],
            ],
        ],
        [
            'the second game in a Spider House',
            twoTokenPack,
            read({
                counters: { smallKeys: 0, skulltulas: 12, strayFairies: 0, rupees: 95 },
                flags: { has_boss_key: false },
            }),
            [
                ['00', 'Small Key', true, icon('small_key'), null],
                ['No', 'Boss Key', true, icon('boss_key'), null],
                ['12', 'Skulltulas', false, icon('gold_skulltula'), null],
                ['00', 'Stray Fairies', true, undefined, null],
            ],
        ],
        /* the title screen reads no save: nothing to show, not zeros */
        ['nothing read', oneTokenPack, title, []],
    ])('%s', (_name, pack, gameState, cells) => {
        expect(renderCounterRow(pack, gameState)).toEqual(cells);
    });
});

it("ITEMS-39: draws a Pack error as Items' cards do, in the error class with its reason", () => {
    const pack = packData({
        counters: [
            { id: 'best', label: 'Best', format: 'duration' },
            { id: 'keys', label: 'Keys' },
        ],
        counterRow: [
            { kind: 'count', counter: 'best' },
            { kind: 'count', counter: 'keys' },
        ],
    });
    const container = mountCounterRow(
        pack,
        state({ inventory: [], counters: { best: 1.5, keys: 0 } }),
        new Set(),
        { scope: EVERYTHING_SCOPE },
    );
    const values = [...container.querySelectorAll('.counters-grid .counter-val')].map(v => [
        v.textContent,
        v.className,
        v.getAttribute('title'),
    ]);
    expect(values).toEqual([
        ['Pack error', 'counter-val is-pack-error', "best: 1.5 isn't whole milliseconds"],
        ['00', 'counter-val is-muted', null],
    ]);
});

it('ITEMS-46: says why a Pack error is one on a line at the foot of its card, and only on that card', () => {
    const pack = packData({
        counters: [
            { id: 'best', label: 'Best', format: 'duration' },
            { id: 'keys', label: 'Keys' },
        ],
        counterRow: [
            { kind: 'count', counter: 'best' },
            { kind: 'count', counter: 'keys' },
        ],
    });
    const container = mountCounterRow(
        pack,
        state({ inventory: [], counters: { best: 1.5, keys: 0 } }),
        new Set(),
        { scope: EVERYTHING_SCOPE },
    );
    const cells = [...container.querySelectorAll('.counters-grid .counter-cell')].map(cell => [
        cell.querySelector('.counter-lbl')?.textContent,
        [...cell.children].map(c => c.className),
        cell.querySelector('.counter-pack-reason')?.textContent ?? null,
    ]);
    expect(cells).toEqual([
        [
            'Best',
            ['counter-top-row', 'counter-bottom-row', 'counter-pack-reason'],
            "1.5 isn't whole milliseconds",
        ],
        ['Keys', ['counter-top-row', 'counter-bottom-row'], null],
    ]);
});

it("opens the checklist of the set its counter totals, whatever the set's icon", () => {
    const pack = packData({
        counters: [{ id: 'coins', label: 'Coins', icon: 'coin' }],
        collectibles: [
            { id: 'all_coins', title: 'Coins', noun: 'Coin', counter: 'coins', entries: [] },
        ],
        counterRow: [{ kind: 'count', counter: 'coins' }],
    });
    expect(renderCounterRow(pack, state({ counters: { coins: 3 } }))).toEqual([
        ['03', 'Coins', false, undefined, 'Coin checklist'],
    ]);
});

it('ITEMS-41: a counter opens the checklist it names, so several counts open one list', () => {
    const pack = packData({
        counters: [
            { id: 'explored', label: 'Rooms', max: 9 },
            { id: 'here', label: 'Rooms here', max: 3, opens: { checklist: 'rooms' } },
            { id: 'gold', label: 'Gold' },
        ],
        collectibles: [
            { id: 'rooms', title: 'Rooms', noun: 'Room', counter: 'explored', entries: [] },
        ],
        counterRow: [
            { kind: 'count', counter: 'explored' },
            { kind: 'count', counter: 'here' },
            { kind: 'count', counter: 'gold' },
        ],
    });
    const cells = renderCounterRow(pack, state({ counters: { explored: 3, here: 1, gold: 5 } }));
    expect(cells.map(c => c[4])).toEqual(['Room checklist', 'Room checklist', null]);
});

/* regression: once any set had entries, every counter opened a checklist, an unbuilt one as 0/0 */
it("ITEMS-08: doesn't open a set's checklist until that set's entries have loaded", () => {
    const pack = packData({
        counters: [
            { id: 'coins', label: 'Coins' },
            { id: 'gems', label: 'Gems' },
        ],
        collectibles: [
            { id: 'all_coins', title: 'Coins', noun: 'Coin', counter: 'coins', entries: [] },
            { id: 'all_gems', title: 'Gems', noun: 'Gem', counter: 'gems' },
        ],
        counterRow: [
            { kind: 'count', counter: 'coins' },
            { kind: 'count', counter: 'gems' },
        ],
    });
    const cells = renderCounterRow(
        pack,
        state({ counters: { coins: 3, gems: 1 } }),
        new Set(['all_coins']),
    );
    expect(cells.map(c => c[4])).toEqual(['Coin checklist', null]);
});

/* regression (mabelguide-ps1 abe1473): the row drew a counter its pack's revealWhen keeps back */
describe('SPOILERS-21: the key and token row at each spoiler level', () => {
    const pack = packData({
        flagSets: ['story'],
        counters: [
            { id: 'keys', label: 'Keys' },
            {
                id: 'secondRelics',
                label: 'Second Castle Relics',
                revealWhen: { flag: 'second_castle' },
            },
        ],
        counterRow: [
            { kind: 'count', counter: 'keys' },
            { kind: 'count', counter: 'secondRelics' },
        ],
    });
    const at = (gameState: GameState, level: 'found' | 'left' | 'all', reveals: string[] = []) => {
        const scope = scopeAt(level, { catalogue: pack.catalogue, state: gameState, reveals });
        return renderCounterRow(pack, gameState, new Set(), scope).map(c => c[1] ?? '?');
    };
    const before = state({
        counters: { keys: 1, secondRelics: 0 },
        flags: { second_castle: false },
    });

    it.each([
        ['found', ['Keys']],
        ['left', ['Keys', '?']],
        ['all', ['Keys', 'Second Castle Relics']],
    ] as const)('at level %s', (level, cells) => {
        expect(at(before, level)).toEqual(cells);
    });

    it('draws the counter once its reveal holds, its value is above nought, or Reveal is pressed', () => {
        expect(at({ ...before, flags: { second_castle: true } }, 'found')).toEqual([
            'Keys',
            'Second Castle Relics',
        ]);
        expect(at({ ...before, counters: { keys: 1, secondRelics: 2 } }, 'found')).toEqual([
            'Keys',
            'Second Castle Relics',
        ]);
        expect(at(before, 'left', ['counter:secondRelics'])).toEqual([
            'Keys',
            'Second Castle Relics',
        ]);
    });

    it('offers the Reveal under the "?"', () => {
        const scope = scopeAt('left', { catalogue: pack.catalogue, state: before });
        const revealed: string[] = [];
        const { container } = render(
            underSpoilers(
                <InventoryPanel
                    titleStrip={null}
                    openPanelOptions={null}
                    setOpenPanelOptions={noop}
                    pack={pack}
                    packLoading={false}
                    gameId="game"
                    gameState={before}
                    manifest={null}
                    localIcons={new Set()}
                    localImageExt="webp"
                    guide={stubGuide()}
                    checklistSets={new Set()}
                    options={{
                        showCounters: true,
                        showEquipment: false,
                        equippedFirst: false,
                        hideFound: false,
                    }}
                    onChangeOptions={noop}
                    contextLabel=""
                    vitals={[]}
                    counters={inventoryCountersFor(pack.catalogue, before)}
                    sortedItems={before.inventory}
                    onOpenSheet={noop}
                    onAsk={noop}
                />,
                scope,
                key => revealed.push(key),
            ),
        );
        const reveal = container.querySelector<HTMLButtonElement>('.counter-cell .reveal-btn');
        reveal?.click();
        expect(revealed).toEqual(['counter:secondRelics']);
    });
});

it("ITEMS-41: a counters card opens the sheet of the checklist it names, not only its set's counter", () => {
    const pack = packData({
        counters: [
            { id: 'explored', label: 'Rooms', max: 9 },
            { id: 'here', label: 'Rooms here', max: 3, opens: { checklist: 'rooms' } },
        ],
        collectibles: [
            { id: 'rooms', title: 'Rooms', noun: 'Room', counter: 'explored', entries: [] },
        ],
        inventoryLayouts: [{ kind: 'counters', id: 'c', title: 'Castle', counters: ['here'] }],
    });
    const st = state({ counters: { explored: 3, here: 1 } });
    const opened: (string | null)[] = [];
    const { container } = render(
        underSpoilers(
            <InventoryPanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={noop}
                pack={pack}
                packLoading={false}
                gameId="game"
                gameState={st}
                manifest={null}
                localIcons={new Set()}
                localImageExt="webp"
                guide={stubGuide()}
                checklistSets={new Set(['rooms'])}
                options={{
                    showCounters: true,
                    showEquipment: false,
                    equippedFirst: false,
                    hideFound: false,
                }}
                onChangeOptions={noop}
                contextLabel=""
                vitals={[]}
                counters={inventoryCountersFor(pack.catalogue, st)}
                sortedItems={st.inventory}
                onOpenSheet={id => opened.push(id)}
                onAsk={noop}
            />,
            scopeAt('all'),
        ),
    );
    container.querySelector<HTMLButtonElement>('button.sq-upgrade-card')?.click();
    expect(opened).toEqual(['rooms']);
});

it('ITEMS-46: a cell that opens a checklist is described by its Pack error and why, and only that cell', () => {
    const pack = packData({
        counters: [
            { id: 'best', label: 'Best', format: 'duration' },
            { id: 'coins', label: 'Coins' },
        ],
        collectibles: [
            { id: 'b', title: 'Bests', noun: 'Best', counter: 'best', entries: [] },
            { id: 'c', title: 'Coins', noun: 'Coin', counter: 'coins', entries: [] },
        ],
        counterRow: [
            { kind: 'count', counter: 'best' },
            { kind: 'count', counter: 'coins' },
        ],
    });
    const container = mountCounterRow(
        pack,
        state({ inventory: [], counters: { best: 1.5, coins: 3 } }),
        new Set(['b', 'c']),
        { scope: EVERYTHING_SCOPE },
    );
    const cells = [...container.querySelectorAll('.counters-grid button.counter-cell')].map(b => [
        b.getAttribute('aria-label'),
        spokenDescription(b, container),
    ]);
    expect(cells).toEqual([
        ['Best checklist', "Pack error 1.5 isn't whole milliseconds"],
        ['Coin checklist', null],
    ]);
});

describe('Inventory while the pack loads (SHELL-30)', () => {
    it('SHELL-30: the live values are there at once, and the grids say they are loading in their place until the pack answers', () => {
        const vitals: Vital[] = [{ role: 'health', label: 'Health', pct: 80 }];
        const loading = render(panel(['sword'], undefined, { vitals, packLoading: true }));
        expect(loading.container.querySelector('.vitals-strip')).not.toBeNull();
        expect(loading.container.textContent).toContain('Sword');
        expect(loading.container.querySelector('.pack-pending')?.textContent).toBe(
            "Loading this game's item grids…",
        );
        expect(loading.container.querySelector('[role=status].pack-pending')).not.toBeNull();
        /* a game no plugin covers has no grids to wait for: no loading line */
        const none = render(panel(['sword'], undefined, { vitals, packLoading: false }));
        expect(none.container.querySelector('.pack-pending')).toBeNull();
        /* loaded, the grids stand where the line was */
        const loaded = render(panel(['sword'], swordGrid, { vitals }));
        expect(loaded.container.querySelector('.pack-pending')).toBeNull();
    });
});

describe('InventoryPanel: pictures from older maps (MAP-101)', () => {
    it('MAP-101: says once, for the page and not for each picture, that a rebuild redraws them, and the line opens the cog on the plugin', () => {
        const opened: string[] = [];
        const notice = (
            <RebuildNotice pluginId="plugin-a" gameId="zelda" onOpen={id => opened.push(id)} />
        );
        const r = render(panel(['sword', 'bow'], undefined, { rebuildNotice: notice }));
        const lines = [...r.container.querySelectorAll('.plugin-job-note')];
        expect(lines).toHaveLength(1);
        expect(lines[0]?.textContent).toContain(
            'maps and pictures were built with an older version',
        );
        r.click(r.button(/Rebuild in the cog/));
        expect(opened).toEqual(['zelda']);
    });

    it('MAP-100: says nothing when the build is current or none was built', () => {
        const none = <RebuildNotice pluginId={null} gameId="zelda" onOpen={noop} />;
        const r = render(panel(['sword'], undefined, { rebuildNotice: none }));
        expect(r.text()).not.toContain('older version');
    });
});

describe('ITEMS-115: the Gear list marks the item in use', () => {
    const gear = () =>
        render(
            panel(['sword', 'bow'], undefined, {
                gameState: state({ inventory: ['sword', 'bow'], equipped: 'bow' }),
            }),
        ).container;

    it('rims only that row, says no "Eq", and says "in use" to a screen reader', () => {
        const rows = [...gear().querySelectorAll('.item-cell')];
        expect(rows.map(row => row.classList.contains('eq'))).toEqual([false, true]);
        expect(rows.map(row => row.querySelector('.visually-hidden')?.textContent)).toEqual([
            undefined,
            'in use',
        ]);
        expect(rows.map(row => row.textContent)).toEqual(['Sword', 'Bow in use']);
        expect(gear().querySelector('.eq-dot')).toBeNull();
    });

    it('draws that row’s rim in the game’s rim colour, inside the row, as a slot’s', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rule = /\.item-cell\.eq\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(rule).toMatch(/box-shadow:\s*inset 0 0 0 3px var\(--equipped-rim\)\s*;/);
        expect(css).not.toMatch(/\.eq-dot\s*\{/);
    });
});
