import { type ActorFilter } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { ActorNotes } from '../notes/actorNotes.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ActorSection } from './ActorSection.js';

/* ITEMS-97: a name's ask holds "All", even when it lands before the list has any enemies */
const AREA: ActorFilter = {
    id: 'area',
    label: 'Area',
    startsOnHere: true,
    choices: [
        { id: 'temple', label: 'Temple', locationId: 'temple' },
        { id: 'crypt', label: 'Crypt', locationId: 'crypt' },
    ],
};
const NOTES: ActorNotes = {
    bat: { name: 'Bat', filters: { area: ['temple'] } },
    ghoul: { name: 'Ghoul', filters: { area: ['crypt'] } },
};

function section(notes: ActorNotes, focus: { key: string; seq: number } | null) {
    const s = state({ locationId: 'temple' });
    return underSpoilers(
        <ActorSection
            section={{ id: 'enemies', title: 'Enemies', filters: [AREA], namesSafe: true }}
            notes={notes}
            state={s}
            open
            onToggle={() => undefined}
            pictureSrc={() => null}
            focus={focus}
        />,
        scopeAt('all', { state: s }),
    );
}
const held = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll('[aria-pressed="true"]')].map(e => e.textContent);
const openOnes = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll('.actor-entry.is-open .guide-entry-title')].map(
        e => e.textContent,
    );

describe('ITEMS-97: the ask holds All', () => {
    it('ITEMS-97: an ask that lands while the list has no enemies yet still holds All when they load', () => {
        const r = render(section({}, { key: 'ghoul', seq: 1 }));
        r.rerender(section(NOTES, { key: 'ghoul', seq: 1 }));
        expect(held(r)).toEqual(['All']);
        expect(openOnes(r)).toEqual(['Ghoul']);
    });

    it('ITEMS-97: a chip tapped after the ask is held, and All again after that', () => {
        const r = render(section(NOTES, { key: 'ghoul', seq: 1 }));
        const chip = (name: string) =>
            [...r.container.querySelectorAll<HTMLElement>('button')].find(
                b => b.textContent === name,
            );
        r.click(chip('Temple'));
        expect(held(r)).toEqual(['Temple']);
        r.click(chip('All'));
        expect(held(r)).toEqual(['All']);
    });
});
