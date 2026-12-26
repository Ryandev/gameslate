import { describe, expect, it } from 'vitest';
import type { PackData, SpoilerLevel } from '@gameslate/sdk';
import { ReferencePanel } from '../panels/ReferencePanel.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* The moves, bestiary and obstacles pages. Every name and line is made up. */

const pack = (): PackData =>
    packData({
        items: [
            { id: 'lamp', label: 'The Lamp' },
            { id: 'key', label: 'The Key' },
        ],
        reference: [
            {
                id: 'spells',
                title: 'Spells',
                entries: [
                    {
                        id: 'spark',
                        title: 'Spark',
                        summary: 'A small flash.',
                        notes: ['Costs one heart.'],
                        sequence: ['down', 'down-forward', 'forward', 'A'],
                        item: 'lamp',
                    },
                    {
                        id: 'gale',
                        title: 'Gale',
                        summary: 'Blows things away.',
                        sequence: ['up', 'back'],
                        area: 'The tower',
                        revealWhen: { flag: 'tower' },
                    },
                ],
            },
        ],
        manual: {
            sections: [{ id: 'spells', title: 'Spells', kind: 'moves', ref: 'spells' }],
        },
    });

function panel(
    level: SpoilerLevel,
    over: { flags?: Record<string, boolean>; has?: string[] } = {},
) {
    const gameState = state({ flags: over.flags ?? { tower: false }, inventory: over.has ?? [] });
    return render(
        underSpoilers(
            <ReferencePanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                pack={pack()}
                packLoading={false}
                gameState={gameState}
                refOpen={{}}
                onToggleSection={() => undefined}
                guide={stubGuide({ iconSrc: id => `/icons/${id}.png`, itemLabel: id => id })}
                actorNotes={null}
                actorPictureSrc={() => null}
            />,
            scopeAt(level, { state: gameState }),
        ),
    );
}

describe('the moves page (REFMAN-32)', () => {
    it('REFMAN-32: a card each with name, arrows, summary and notes', () => {
        const r = panel('all', { flags: { tower: true } });
        const cards = [...r.container.querySelectorAll('.move-card')];
        expect(cards).toHaveLength(2);
        expect(cards[0]?.textContent).toContain('Spark');
        expect(cards[0]?.textContent).toContain('A small flash.');
        expect(cards[0]?.textContent).toContain('Costs one heart.');
        expect(cards[0]?.querySelector('[aria-label="sequence"]')).not.toBeNull();
        expect(cards[1]?.querySelector('[aria-label="sequence"]')).not.toBeNull();
    });

    it('REFMAN-32: "Cast" is said once the spell is owned, not before', () => {
        expect(panel('all').container.querySelector('.move-card .is-done')).toBeNull();
        const r = panel('all', { has: ['lamp'] });
        expect(r.container.querySelector('.move-card .is-done')).not.toBeNull();
        expect(r.text()).toContain('Cast');
    });

    it('REFMAN-15 REFMAN-32: a held-back spell is "?" and its area, with no name, arrows or text', () => {
        const r = panel('left');
        const held = r.container.querySelector('.move-card.is-held');
        expect(held?.textContent).toContain('?');
        expect(held?.textContent).toContain('The tower');
        expect(held?.querySelector('[aria-label="sequence"]')).toBeNull();
        expect(r.text()).not.toContain('Gale');
        expect(r.text()).not.toContain('Blows things away.');
    });

    it('REFMAN-32: at the most hidden setting the held-back spell has no card', () => {
        const r = panel('found', { has: ['lamp'] });
        expect(r.container.querySelectorAll('.move-card')).toHaveLength(1);
        expect(r.text()).not.toContain('The tower');
    });
});
