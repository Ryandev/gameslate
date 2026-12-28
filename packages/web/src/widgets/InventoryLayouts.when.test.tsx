import { describe, expect, it } from 'vitest';
import { stubGuide } from '../testing/guide.js';
import { packData, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { InventoryLayouts } from './InventoryLayouts.js';

/* one entry per game variant for one item: the one whose `when` holds is the detail (QUEST-47) */
const catalogue = packData({
    items: [
        { id: 'pistol', label: 'Pistol' },
        { id: 'freedoom', label: 'Freedoom' },
    ],
    inventoryLayouts: [
        { kind: 'slotGrid', id: 'g', title: 'Items', columns: 3, slots: ['pistol'] },
    ],
    itemGuide: [
        {
            id: 'ig_a',
            title: 'A',
            item: 'pistol',
            summary: 'Item guide, Doom.',
            when: { has: 'freedoom' },
        },
    ],
    reference: [
        {
            id: 'play',
            title: 'Play',
            entries: [
                {
                    id: 'doom',
                    title: 'Doom',
                    item: 'pistol',
                    summary: 'Doom pistol.',
                    when: { not: { has: 'freedoom' } },
                },
                {
                    id: 'free',
                    title: 'Freedoom',
                    item: 'pistol',
                    summary: 'Freedoom handgun.',
                    when: { has: 'freedoom' },
                },
            ],
        },
    ],
}).catalogue;

function detail(inventory: string[]) {
    const r = render(
        underSpoilers(
            <InventoryLayouts
                catalogue={catalogue}
                state={state({ inventory })}
                iconUrl={() => null}
                onAsk={() => undefined}
                onOpenCounter={() => undefined}
                guide={stubGuide()}
                checklistSets={new Set()}
                hideFound={false}
            />,
            scopeAt('all'),
            () => undefined,
        ),
    );
    r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
    return r.container.querySelector('.mm-mask-detail')?.textContent ?? '';
}

describe('InventoryLayouts: a when on the entry behind a slot detail (QUEST-47)', () => {
    it('QUEST-47: takes the entry whose when holds, not the first naming the item', () => {
        const text = detail(['pistol']);
        expect(text).toContain('Doom pistol.');
        expect(text).not.toContain('Freedoom handgun.');
    });
    it('QUEST-47: the other variant draws its own entry, and an item guide entry that when leaves out is skipped', () => {
        const text = detail(['pistol', 'freedoom']);
        expect(text).toContain('Item guide, Doom.');
        const none = detail(['pistol']);
        expect(none).not.toContain('Item guide, Doom.');
    });
});
