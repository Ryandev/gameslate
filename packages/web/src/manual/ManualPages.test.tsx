import { describe, expect, it } from 'vitest';
import type { PackData, SpoilerLevel } from '@gameslate/sdk';
import { ReferencePanel } from '../panels/ReferencePanel.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* REFMAN-28, REFMAN-29: the people and controls pages. Every name and line is made up. */

const pack = (): PackData =>
    packData({
        items: [],
        reference: [
            {
                id: 'cast',
                title: 'Cast',
                entries: [
                    {
                        id: 'hero',
                        title: 'The Keeper',
                        icon: 'keeper',
                        summary: 'Holds the gate.',
                        notes: ['Carries a lamp.'],
                        area: 'The gate',
                    },
                    {
                        id: 'late',
                        title: 'The Pale Duke',
                        summary: 'Waits below.',
                        area: 'The cellar',
                        revealWhen: { flag: 'cellar' },
                    },
                ],
            },
            {
                id: 'pad',
                title: 'Pad',
                pad: 'ps',
                entries: [
                    {
                        id: 'moves',
                        title: 'Moves',
                        rows: [{ label: 'Jump', detail: 'Jump up', buttons: ['Cross'] }],
                    },
                ],
            },
        ],
        manual: {
            sections: [
                { id: 'cast', title: 'Characters', kind: 'people', ref: 'cast' },
                { id: 'pad', title: 'Controls', kind: 'controls', ref: 'pad', pad: 'ps' },
            ],
        },
    });

function panel(level: SpoilerLevel, flags: Record<string, boolean> = { cellar: false }) {
    return render(
        underSpoilers(
            <ReferencePanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                pack={pack()}
                packLoading={false}
                gameState={state({ flags })}
                refOpen={{}}
                onToggleSection={() => undefined}
                guide={stubGuide({ iconSrc: id => `/icons/${id}.png` })}
                actorNotes={null}
                actorPictureSrc={() => null}
            />,
            scopeAt(level, { state: state({ flags }) }),
        ),
    );
}

describe('the people page (REFMAN-28)', () => {
    it('REFMAN-28: a card with its portrait, title, summary and notes', () => {
        const r = panel('all');
        const hero = [...r.container.querySelectorAll('.person-card')].find(c =>
            c.textContent?.includes('The Keeper'),
        );
        expect(hero?.querySelector('img')?.getAttribute('src')).toBe('/icons/keeper.png');
        expect(hero?.textContent).toContain('Holds the gate.');
        expect(hero?.textContent).toContain('Carries a lamp.');
    });

    it('REFMAN-28: a held-back person is a silhouette and a "?", with its area and nothing else', () => {
        const r = panel('left');
        const held = r.container.querySelector('.person-card.is-held');
        expect(held).not.toBeNull();
        expect(held?.querySelector('.person-silhouette')).not.toBeNull();
        expect(held?.textContent).toContain('?');
        expect(held?.textContent).toContain('The cellar');
        expect(r.text()).not.toContain('The Pale Duke');
        expect(r.text()).not.toContain('Waits below.');
        expect(r.container.querySelector('.person-card.is-held img')).toBeNull();
    });

    it('REFMAN-28: at the most hidden setting the held-back person has no card at all', () => {
        const r = panel('found');
        expect(r.container.querySelectorAll('.person-card')).toHaveLength(1);
        expect(r.text()).not.toContain('The cellar');
    });

    it('REFMAN-28: once its revealWhen holds the person shows in full', () => {
        const r = panel('left', { cellar: true });
        expect(r.container.querySelectorAll('.person-card.is-held')).toHaveLength(0);
        expect(r.text()).toContain('Waits below.');
    });
});

describe('the controls page (REFMAN-29)', () => {
    const open = (level: SpoilerLevel) => {
        const r = panel(level);
        r.click(r.button('Controls'));
        return r;
    };

    it('REFMAN-29: is the pad panel’s drawing, with the moves under it', () => {
        const r = open('all');
        expect(r.container.querySelector('.ref-page .pad-set')).not.toBeNull();
        expect(r.container.querySelector('.ref-page .pad-figure')).not.toBeNull();
    });

    it('REFMAN-29: the bar offers both kinds', () => {
        const names = [...panel('all').container.querySelectorAll('.ref-bar-entry')].map(
            e => e.textContent,
        );
        expect(names).toEqual(['Characters', 'Controls']);
    });
});
