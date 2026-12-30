import type { GameState, ReferenceSection, SpoilerLevel } from '@mabelguide/sdk';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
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
const gossipStone = { id: 'stone', title: 'Gossip Stone', summary: 'Hit it.' };
const secrets: ReferenceSection = {
    id: 'secrets',
    title: 'Secrets',
    entries: [
        { id: 'fairy', title: 'Great Fairy', summary: 'A fountain.', done: { flag: 'fairy' } },
        gossipStone,
    ],
};
const songs: ReferenceSection = {
    id: 'songs',
    title: 'Songs',
    entries: [{ id: 'lullaby', title: "Zelda's Lullaby", notes: ['Opens crests.'] }],
};

const guide: GuideContext = {
    iconFor: id => (id === 'slingshot' ? `/icons/${id}.webp` : null),
    iconSrc: icon => (icon === 'gs_token' ? `/icons/${icon}.webp` : null),
    itemLabel: id => (id === 'sword' ? 'Kokiri Sword' : id),
    pinHere: () => null,
    routeTo: () => undefined,
    locationName: () => undefined,
    isHere: () => false,
    ask: () => undefined,
    keyNames: [],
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

/* the tick-or-ring marks' spoken labels, in order */
const marks = (r: { container: HTMLElement }) =>
    [...r.container.querySelectorAll('.guide-mark')].map(m => m.getAttribute('aria-label') ?? '');

const player = state({ inventory: ['slingshot'], flags: { fairy: false } });

describe('ReferenceSections: guide rows', () => {
    it('QUEST-01: shows the summary and owned state, and the details only once tapped', () => {
        const r = renderSections([items], player);
        expect(r.text()).toContain('Shoots seeds at switches and eyes.');
        expect(marks(r)).toEqual(['Have', 'Not yet']);
        expect(r.container.querySelector('.guide-mark.is-done')?.textContent).toBe('✓');
        expect(r.text()).not.toContain('second floor');
        expect(r.text()).not.toMatch(/\b(Found|Not found|Collected|Uncollected|Not yet|Have)\b/);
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
        ['one it says is not', state({ flags: { fairy: false } }), 'Missing'],
    ])('ITEMS-03: marks %s, and says it only to a screen reader', (_, s, said) => {
        const r = renderSections([secrets], s);
        expect(marks(r)).toContain(said);
        expect(r.text()).not.toMatch(
            /\b(Found|Not found|Missing|Collected|Uncollected|Not yet|Done)\b/,
        );
    });

    it("MISSIONS-06: says a secret's flag isn't read with the unknown mark, never the words", () => {
        const r = renderSections([secrets], state({ flags: {} }));
        expect(r.spoken()).toContain('[Not tracked]');
        expect(r.text()).not.toMatch(/not tracked/i);
    });

    it('says an unread state with the unknown mark, never as an empty ring', () => {
        const r = renderSections([secrets], state({ flags: {} }));
        expect(marks(r)).toEqual([]);
        expect(r.container.querySelector('.unknown-mark')?.getAttribute('aria-label')).toBe(
            'Not tracked',
        );
    });

    it('gives a row nothing tracks no status at all', () => {
        const r = renderSections([{ ...secrets, entries: [gossipStone] }], player);
        expect(marks(r)).toEqual([]);
        expect(r.spoken()).not.toContain('Not tracked');
    });

    it('leaves rows without a summary as they were: details shown, no tap needed', () => {
        expect(renderSections([songs], player).text()).toContain('Opens crests.');
    });
});

describe("QUEST-08: a Ref entry's own icon", () => {
    const pictures = (r: { container: HTMLElement }) =>
        [...r.container.querySelectorAll('.guide-icon')].map(i => i.getAttribute('src'));

    it('draws it on a row with a summary and on a card, where an item picture is drawn', () => {
        const section: ReferenceSection = {
            id: 'tokens',
            title: 'Tokens',
            entries: [
                { id: 'gs', title: 'Gold Skulltulas', icon: 'gs_token', summary: 'Spiders.' },
                { id: 'gs_card', title: 'Gold Skulltula card', icon: 'gs_token' },
            ],
        };
        const r = renderSections([section], player);
        expect(pictures(r)).toEqual(['/icons/gs_token.webp', '/icons/gs_token.webp']);
        expect(
            r.container.querySelector('.guide-entry-head > .guide-icon + .guide-entry-text'),
        ).not.toBeNull();
        expect(
            r.container.querySelector('.mm-song-title > .guide-icon + .mm-song-name'),
        ).not.toBeNull();
    });

    it("draws the item's picture when an entry names both, and nothing when the item has none", () => {
        const section: ReferenceSection = {
            id: 'both',
            title: 'Both',
            entries: [
                { id: 'a', title: 'A', item: 'slingshot', icon: 'gs_token', summary: 'A.' },
                { id: 'b', title: 'B', item: 'boomerang', icon: 'gs_token', summary: 'B.' },
            ],
        };
        expect(pictures(renderSections([section], player))).toEqual(['/icons/slingshot.webp']);
    });
});

describe('SPOILERS-11: a Ref list at each level', () => {
    const gated: ReferenceSection = {
        id: 'songs',
        title: 'Songs',
        entries: [
            {
                id: 'lullaby',
                title: "Zelda's Lullaby",
                notes: ['Opens crests.'],
                revealWhen: { flag: 'lullaby' },
            },
            {
                id: 'bolero',
                title: 'Bolero of Fire',
                notes: ['To the crater.'],
                revealWhen: { flag: 'bolero' },
            },
        ],
    };
    const s = state({ flags: { lullaby: true, bolero: false } });
    const at = (level: SpoilerLevel, reveals: string[] = []) =>
        render(
            underSpoilers(
                <ReferenceSections
                    sections={[gated]}
                    state={s}
                    ctx={{}}
                    isOpen={() => true}
                    onToggle={() => undefined}
                    guide={guide}
                />,
                scopeAt(level, { state: s, reveals }),
            ),
        );

    it("level 1 with no state read never says nothing's unlocked: it isn't known", () => {
        const none = render(
            underSpoilers(
                <ReferenceSections
                    sections={[gated]}
                    state={null}
                    ctx={{}}
                    isOpen={() => true}
                    onToggle={() => undefined}
                    guide={guide}
                />,
                scopeAt('found', { state: null }),
            ),
        );
        expect(none.text()).not.toContain('Bolero');
        expect(none.text()).not.toContain('Nothing unlocked yet');
        /* with the state read and nothing unlocked, the section is left out (SPOILERS-31) */
        const locked = state({ flags: { lullaby: false, bolero: false } });
        const read = render(
            underSpoilers(
                <ReferenceSections
                    sections={[gated]}
                    state={locked}
                    ctx={{}}
                    isOpen={() => true}
                    onToggle={() => undefined}
                    guide={guide}
                />,
                scopeAt('found', { state: locked }),
            ),
        );
        expect(read.text()).toBe('');
    });

    it('level 1 lists only the unlocked', () => {
        const r = at('found');
        expect(r.text()).toContain("Zelda's Lullaby");
        expect(r.text()).not.toContain('Bolero');
        expect(r.container.querySelector('[data-unseen]')).toBeNull();
    });

    it('level 2 draws a "?" row with its Reveal in a locked one\'s place', () => {
        const r = at('left');
        expect(r.text()).not.toContain('Bolero');
        expect(r.container.querySelector('[data-unseen="ref:songs/bolero"]')).not.toBeNull();
        expect(r.button('Reveal')).toBeDefined();
        expect(at('left', ['ref:songs/bolero']).text()).toContain('Bolero of Fire');
    });

    it('level 3 lists it greyed, "Not yet"', () => {
        const r = at('all');
        expect(r.text()).toContain('Bolero of Fire');
        expect(r.text()).toContain('Not yet');
    });
});

describe('SPOILERS-31: a Ref section left out whole, and a count that follows the level', () => {
    const endings: ReferenceSection = {
        id: 'endings',
        title: 'Endings',
        intro: 'After the throne room.',
        entries: [
            { id: 'a', title: 'Ending A', revealWhen: { flag: 'a' } },
            { id: 'b', title: 'Ending B', revealWhen: { flag: 'b' } },
        ],
    };
    const tracked: ReferenceSection = {
        id: 'secrets',
        title: 'Secrets',
        entries: [
            { id: 'x', title: 'X', done: { flag: 'x' }, revealWhen: { flag: 'x' } },
            { id: 'y', title: 'Y', done: { flag: 'y' }, revealWhen: { flag: 'y' } },
        ],
    };
    const s = state({ flags: { a: false, b: false, x: true, y: false } });
    const at = (level: SpoilerLevel, sections: ReferenceSection[]) =>
        render(
            underSpoilers(
                <ReferenceSections
                    sections={sections}
                    state={s}
                    ctx={{}}
                    isOpen={() => true}
                    onToggle={() => undefined}
                    guide={guide}
                />,
                scopeAt(level, { state: s }),
            ),
        );

    it('level 1 draws no heading, intro or count for a section with nothing drawn', () => {
        const r = at('found', [endings]);
        expect(r.text()).toBe('');
    });

    it('level 2 draws the "?" rows but no 0/N; level 3 draws the count', () => {
        const left = at('left', [endings]);
        expect(left.text()).toContain('Endings');
        expect(left.text()).not.toMatch(/\d\/\d/);
        expect(at('all', [endings]).text()).toContain('0/2');
    });

    it('level 1 counts only the entries drawn; levels 2 and 3 the whole set', () => {
        expect(at('found', [tracked]).text()).toContain('1/1');
        expect(at('left', [tracked]).text()).toContain('1/2');
        expect(at('all', [tracked]).text()).toContain('1/2');
    });
});

describe("QUEST-18: a Ref entry's large picture", () => {
    const pictured: ReferenceSection = {
        id: 'chars',
        title: 'Characters',
        entries: [
            { id: 'sling', title: 'Fairy Slingshot', item: 'slingshot', summary: 'Shoots seeds.' },
            { id: 'bare', title: 'Boomerang', item: 'boomerang', summary: 'Stuns.' },
        ],
    };
    const large = (r: { container: HTMLElement }) =>
        [...r.container.querySelectorAll('img.actor-picture')].map(i => i.getAttribute('src'));

    it('stays the small icon in the row, and opens as the framed picture an enemy has', () => {
        const r = renderSections([pictured], player);
        expect(large(r)).toEqual([]);
        expect(r.container.querySelectorAll('.guide-entry-head .guide-icon')).toHaveLength(1);
        r.click(r.button(/Fairy Slingshot/));
        expect(large(r)).toEqual(['/icons/slingshot.webp']);
        expect(r.container.querySelector('.guide-entry-body > .actor-picture')).not.toBeNull();
        expect(r.container.querySelectorAll('.guide-entry-head .guide-icon')).toHaveLength(1);
    });

    it('draws none for an opened entry that has no picture', () => {
        const r = renderSections([pictured], player);
        r.click(r.button(/Boomerang/));
        expect(large(r)).toEqual([]);
    });

    it('draws no picture, large or small, for a row drawn as "?"', () => {
        const masked: ReferenceSection = {
            id: 'chars',
            title: 'Characters',
            entries: [
                {
                    id: 'sling',
                    title: 'Fairy Slingshot',
                    item: 'slingshot',
                    summary: 'Shoots seeds.',
                    revealWhen: { flag: 'seen' },
                },
            ],
        };
        const s = state({ flags: { seen: false } });
        const r = render(
            underSpoilers(
                <ReferenceSections
                    sections={[masked]}
                    state={s}
                    ctx={{}}
                    isOpen={() => true}
                    onToggle={() => undefined}
                    guide={guide}
                />,
                scopeAt('left', { state: s }),
            ),
        );
        expect(r.container.querySelector('[data-unseen="ref:chars/sling"]')).not.toBeNull();
        expect(r.container.querySelectorAll('img')).toHaveLength(0);
    });
});

describe('SPOILERS-84: a Ref list on the title, where no save is read', () => {
    const section: ReferenceSection = {
        id: 'songs',
        title: 'Songs',
        entries: [{ id: 'bolero', title: 'Bolero of Fire', done: { flag: 'bolero' } }],
    };
    const on = (phase: 'title' | 'in_stage', level: SpoilerLevel) => {
        const s = state({ phase, flags: {} });
        return render(
            underSpoilers(
                <ReferenceSections
                    sections={[section]}
                    state={s}
                    ctx={{}}
                    isOpen={() => true}
                    onToggle={() => undefined}
                    guide={guide}
                />,
                scopeAt(level, { state: s }),
            ),
        );
    };
    it('names no entry at level 2 or 1, and names it at Everything and in play', () => {
        expect(on('title', 'left').text()).not.toContain('Bolero');
        expect(on('title', 'found').text()).not.toContain('Bolero');
        expect(on('title', 'all').text()).toContain('Bolero');
        expect(on('in_stage', 'left').text()).toContain('Bolero');
    });
});
