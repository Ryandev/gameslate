import type { GameState, ReferenceSection } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../guide-context.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { ReferenceSections } from './ReferenceSections.js';

const items: ReferenceSection = {
    id: 'items',
    title: 'Items',
    entries: [
        {
            id: 'slingshot',
            title: 'Fairy Slingshot',
            item: 'slingshot',
            summary: 'Shoots seeds at switches and eyes.',
            notes: ['A chest on the second floor of the Deku Tree.'],
            needs: ['sword'],
        },
        { id: 'boomerang', title: 'Boomerang', item: 'boomerang', summary: 'Stuns and fetches.' },
    ],
};
const secrets: ReferenceSection = {
    id: 'secrets',
    title: 'Secrets',
    entries: [
        { id: 'fairy', title: 'Great Fairy', summary: 'A fountain.', done: { flag: 'fairy' } },
        { id: 'stone', title: 'Gossip Stone', summary: 'Hit it.' },
    ],
};
const songs: ReferenceSection = {
    id: 'songs',
    title: 'Songs',
    entries: [{ id: 'lullaby', title: "Zelda's Lullaby", notes: ['Opens crests.'] }],
};

const guide: GuideContext = {
    iconFor: id => (id === 'slingshot' ? `/icons/${id}.webp` : null),
    itemLabel: id => (id === 'sword' ? 'Kokiri Sword' : id),
    pinHere: () => null,
    routeTo: () => undefined,
    locationName: () => undefined,
    isHere: () => false,
    ask: () => undefined,
};

function renderSections(sections: ReferenceSection[], s: GameState | null) {
    return render(
        <ReferenceSections
            sections={sections}
            state={s}
            ctx={{}}
            isOpen={() => true}
            onToggle={() => undefined}
            guide={guide}
        />,
    );
}

const player = state({ inventory: ['slingshot'], flags: { fairy: false } });

describe('ReferenceSections: guide rows', () => {
    it('shows the summary and owned state, and the details only once tapped', () => {
        const r = renderSections([items], player);
        expect(r.text()).toContain('Shoots seeds at switches and eyes.');
        expect(r.text()).toContain('Have');
        expect(r.text()).toContain('Not yet');
        expect(r.text()).not.toContain('second floor');
        r.click(r.button(/Fairy Slingshot/));
        expect(r.text()).toContain('A chest on the second floor of the Deku Tree.');
        expect(r.text()).toContain('Kokiri Sword');
    });

    it("shows the item's in-game icon when the player's assets have it", () => {
        const r = renderSections([items], player);
        const srcs = [...r.container.querySelectorAll('img')].map(i => i.getAttribute('src'));
        expect(srcs).toEqual(['/icons/slingshot.webp']);
    });

    it('counts what the save ticks off in the heading', () => {
        expect(renderSections([items], player).text()).toContain('1/2');
    });

    it.each<[string, GameState, string]>([
        ['a secret the save says is found', state({ flags: { fairy: true } }), 'Found'],
        ['one it says is not', state({ flags: { fairy: false } }), 'Not found'],
        ["one whose flag isn't read", state({ flags: {} }), 'Not tracked'],
    ])('%s', (_, s, pill) => {
        expect(renderSections([secrets], s).text()).toContain(pill);
    });

    it('gives a row nothing tracks no status at all', () => {
        const r = renderSections([{ ...secrets, entries: [secrets.entries[1]] }], player);
        expect(r.text()).not.toMatch(/Found|Not found|Not tracked/);
    });

    it('leaves rows without a summary as they were: details shown, no tap needed', () => {
        expect(renderSections([songs], player).text()).toContain('Opens crests.');
    });
});
