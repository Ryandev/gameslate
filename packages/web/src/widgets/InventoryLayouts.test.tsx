import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { packData, state } from '../testing/fixtures.js';
import { InventoryLayouts } from './InventoryLayouts.js';

const noop = () => undefined;

function renderLayouts(
    catalogue: Parameters<typeof packData>[0],
    counters: Record<string, number>,
    inventory: string[] = [],
) {
    return render(
        <InventoryLayouts
            catalogue={packData(catalogue).catalogue}
            state={state({ counters, inventory })}
            iconUrl={() => null}
            onAsk={noop}
            onOpenCounter={noop}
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
    it('shows an unread counter as unknown by default', () => {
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
        expect([...container.querySelectorAll('.counter-val')].map(e => e.textContent)).toEqual([
            '4',
            '—',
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
});
