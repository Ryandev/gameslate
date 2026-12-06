import type { PackData } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { InventoryPanel } from './InventoryPanel.js';

const noop = () => undefined;
/* a pack whose slot grid shows the sword, so the equipment list leaves it out */
const swordGrid = packData({
    items: [{ id: 'sword', label: 'Sword' }],
    inventoryLayouts: [
        { kind: 'slotGrid', id: 'gear', title: 'Gear', columns: 4, slots: ['sword'] },
    ],
});

function renderEquipment(sortedItems: string[] | undefined, pack?: PackData) {
    const { container } = render(
        <InventoryPanel
            isSinglePanel={false}
            openPanelOptions={null}
            setOpenPanelOptions={noop}
            onOpenGlobalSettings={noop}
            pack={pack}
            gameId="game"
            gameState={state()}
            manifest={null}
            localIcons={new Set()}
            collectiblesReady={false}
            options={{ showCounters: false, showEquipment: true, equippedFirst: false }}
            onChangeOptions={noop}
            locationTitle="Temple"
            contextLabel=""
            counters={[]}
            sortedItems={sortedItems}
            onOpenSheet={noop}
            onAsk={noop}
        />,
    );
    const kicker = [...container.querySelectorAll('.sec-kicker')].find(k =>
        k.textContent?.startsWith('Equipment & Items'),
    );
    const section = kicker?.parentElement;
    return {
        count: kicker?.lastElementChild?.textContent,
        note: section?.querySelector('.empty-note')?.textContent,
        items: [...(section?.querySelectorAll('.item-cell') ?? [])].map(e => e.textContent),
    };
}

describe('InventoryPanel equipment list', () => {
    /* fail-loud: unknown is not false. An unread inventory isn't "no equipment" */
    it("says Not tracked while the game's inventory isn't read", () => {
        expect(renderEquipment(undefined)).toEqual({
            count: 'Not tracked',
            note: "The game isn't reporting its items right now.",
            items: [],
        });
    });

    it('says it holds nothing when the inventory is read and empty', () => {
        expect(renderEquipment([])).toEqual({
            count: '0 Items',
            note: 'No equipment recorded yet.',
            items: [],
        });
    });

    it("leaves out items a pack's slot grid shows, and stays Not tracked when unread", () => {
        expect(renderEquipment(['sword', 'bow'], swordGrid)).toMatchObject({
            count: '1 Items',
            items: ['Bow'],
        });
        expect(renderEquipment(undefined, swordGrid).count).toBe('Not tracked');
    });
});
