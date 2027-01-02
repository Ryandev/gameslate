import { describe, expect, it } from 'vitest';
import { stubGuide } from '../testing/guide.js';
import { packData, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { InventoryLayouts } from './InventoryLayouts.js';

const noop = () => undefined;

/* a partner grid, as Paper Mario: The Thousand-Year Door draws its party (#1507) */
const catalogue = packData({
    items: [
        { id: 'goombella', label: 'Goombella', short: 'Gmb' },
        { id: 'koops', label: 'Koops', short: 'Kps' },
    ],
    inventoryLayouts: [
        {
            kind: 'slotGrid',
            id: 'partners',
            title: 'Partners',
            columns: 2,
            slots: ['goombella', 'koops'],
        },
    ],
}).catalogue;

function slots(equipped: string | null | undefined) {
    const drawn = render(
        underSpoilers(
            <InventoryLayouts
                catalogue={catalogue}
                state={state({ inventory: ['goombella', 'koops'], equipped })}
                iconUrl={() => null}
                onAsk={noop}
                onOpenCounter={noop}
                guide={stubGuide()}
                checklistSets={new Set()}
                hideFound={false}
            />,
            scopeAt('all', { reveals: [] }),
            noop,
        ),
    );
    return [...drawn.container.querySelectorAll('.mm-mask-slot')].map(slot => [
        slot.textContent,
        slot.classList.contains('is-in-use'),
    ]);
}

describe('ITEMS-114: a slot grid marks the item in use', () => {
    it('rims the partner that is out, and only that one', () => {
        expect(slots('koops')).toEqual([
            ['Gmb', false],
            ['Kps in use', true],
        ]);
    });

    it('rims none when nothing is equipped, or the pack does not track it', () => {
        expect(slots(null)).toEqual([
            ['Gmb', false],
            ['Kps', false],
        ]);
        expect(slots(undefined)).toEqual([
            ['Gmb', false],
            ['Kps', false],
        ]);
    });
});
