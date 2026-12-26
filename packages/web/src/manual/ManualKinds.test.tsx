import { describe, expect, it } from 'vitest';
import type { PackData, SpoilerLevel } from '@gameslate/sdk';
import type { ActorNotes } from '../notes/actorNotes.js';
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
        actorNotes: { file: 'enemies.json', reference: { id: 'enemies', title: 'Enemies' } },
        manual: {
            sections: [
                { id: 'spells', title: 'Spells', kind: 'moves', ref: 'spells' },
                { id: 'enemies', title: 'Enemies', kind: 'bestiary', ref: 'enemies' },
            ],
        },
    });

const NOTES: ActorNotes = {
    bat: { name: 'Bat', hp: 2, seenWhen: { flag: 'bat' }, picture: 'bat-art' },
    ghoul: { name: 'Ghoul', hp: 9, seenWhen: { flag: 'ghoul' }, picture: 'ghoul-art' },
};

function panel(
    level: SpoilerLevel,
    over: { flags?: Record<string, boolean>; has?: string[] } = {},
    page?: string,
) {
    const gameState = state({ flags: over.flags ?? { tower: false }, inventory: over.has ?? [] });
    const r = render(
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
                actorNotes={NOTES}
                actorPictureSrc={p => (p ? `/actors/${p}.png` : null)}
            />,
            scopeAt(level, { state: gameState }),
        ),
    );
    if (page) r.click(r.button(page));
    return r;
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

describe('the bestiary page (REFMAN-33)', () => {
    const flags = { tower: true, bat: true, ghoul: false };
    const open = (level: SpoilerLevel) => panel(level, { flags }, 'Enemies');

    it('REFMAN-33: is the enemy grid of the actor list, with no fold-out head of its own', () => {
        const r = open('all');
        const names = [...r.container.querySelectorAll('.ref-page .actor-tile-name')].map(
            e => e.textContent,
        );
        expect(names).toEqual(['Bat', 'Ghoul']);
        expect(r.container.querySelector('.ref-page .ref-acc-head')).toBeNull();
    });

    it('REFMAN-33: a tapped enemy opens its facts', () => {
        const r = open('all');
        r.click(r.button(/^Bat/));
        expect(r.container.querySelector('.ref-page .actor-facts')?.textContent).toContain('2');
    });

    it('REFMAN-15 REFMAN-33: an enemy not met is a "?" tile with no name or picture', () => {
        const r = open('left');
        expect(r.container.querySelectorAll('.ref-page .actor-tile-blank.is-unseen')).toHaveLength(
            1,
        );
        expect(r.text()).not.toContain('Ghoul');
        expect(r.container.querySelector('.ref-page img[src*="ghoul"]')).toBeNull();
    });

    it('REFMAN-16: the bestiary has no search box', () => {
        const r = open('all');
        expect(
            r.container.querySelector('.ref-page input, .ref-page [role="searchbox"]'),
        ).toBeNull();
    });
});
