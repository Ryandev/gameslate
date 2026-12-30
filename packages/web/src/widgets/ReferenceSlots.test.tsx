import type { ReferenceSection, SpoilerLevel } from '@mabelguide/sdk';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { describe, expect, it, vi } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { ReferenceSections } from './ReferenceSections.js';

const stones: ReferenceSection = {
    id: 'stones',
    title: 'Stones',
    slots: { columns: 3 },
    entries: [
        {
            id: 'emerald',
            title: 'Emerald',
            item: 'emerald',
            where: 'The forest',
            uses: ['Opens the door'],
        },
        {
            id: 'ruby',
            title: 'Ruby',
            item: 'ruby',
            sequence: ['up', 'a'],
        },
        { id: 'opal', title: 'Opal', item: 'opal', revealWhen: { has: 'opal' } },
    ],
};

const guide: GuideContext = {
    iconFor: id => (id === 'emerald' ? `/icons/${id}.webp` : null),
    iconSrc: icon => (icon === 'gs_token' ? `/icons/${icon}.webp` : null),
    itemLabel: id => id,
    pinHere: () => null,
    routeTo: () => undefined,
    locationName: () => undefined,
    isHere: () => false,
    ask: () => undefined,
    keyNames: [],
};

const renderStones = (
    inventory: string[] | undefined,
    level: SpoilerLevel = 'left',
    reveals: string[] = [],
    onReveal: (key: string) => void = () => {},
) =>
    render(
        underSpoilers(
            <ReferenceSections
                sections={[stones]}
                state={state({ inventory })}
                ctx={{}}
                isOpen={() => true}
                onToggle={() => undefined}
                guide={guide}
            />,
            scopeAt(level, { reveals }),
            onReveal,
        ),
    );

const slots = (r: { container: HTMLElement }) => [
    ...r.container.querySelectorAll<HTMLElement>('.mm-mask-slot'),
];

describe('ReferenceSections: a section drawn as slots', () => {
    it('QUEST-06, SPOILERS-11: draws every entry in its place: held, not yet, a "?" at level 2 while hidden, and blank at level 1 for all not found', () => {
        const kinds = (r: ReturnType<typeof renderStones>) =>
            slots(r).map(s => s.className.match(/is-(owned|missing|untracked|blank|unseen)/)?.[1]);
        const r = renderStones(['emerald']);
        expect(kinds(r)).toEqual(['owned', 'missing', 'unseen']);
        /* the hidden one gives nothing away */
        expect(r.text()).not.toContain('Opal');
        expect(slots(r)[0]?.querySelector('img')?.getAttribute('src')).toBe('/icons/emerald.webp');
        expect(slots(r)[1]?.textContent).toBe('Ruby');
        const found = renderStones(['emerald'], 'found');
        expect(kinds(found)).toEqual(['owned', 'blank', 'blank']);
        expect(found.text()).not.toContain('Ruby');
    });

    it('QUEST-02: names a slot under its icon, since icons can look alike (every song is a note)', () => {
        const r = renderStones(['emerald']);
        const names = [...r.container.querySelectorAll('.slot-name')].map(n => n.textContent);
        /* the emerald has an icon; the ruby shows its name in the slot, and the opal is hidden */
        expect(names).toEqual(['Emerald']);
        expect(slots(r)[1]?.textContent).toBe('Ruby');
    });

    it('QUEST-05, QUEST-07: opens a tapped slot under its row with where, uses and its sequence; a second tap closes it', () => {
        const r = renderStones(['emerald']);
        r.click(slots(r)[0]);
        expect(slots(r)[0]?.className).toContain('is-selected');
        const detail = r.container.querySelector('.mm-mask-detail');
        /* QUEST-07: the where sentence on its labelled line, before the uses */
        expect(detail?.querySelector('.facts > dt')?.textContent).toBe('Where');
        expect(detail?.querySelector('.fact.is-where')?.textContent).toBe('The forest');
        expect(detail?.querySelector('.facts ~ .entry-uses')).not.toBeNull();
        expect(
            [...(detail?.querySelectorAll('.entry-uses li') ?? [])].map(l => l.textContent),
        ).toEqual(['Opens the door']);
        r.click(slots(r)[1]);
        expect(r.container.querySelector('.mm-mask-detail [aria-label="sequence"]')).not.toBeNull();
        r.click(slots(r)[1]);
        expect(r.container.querySelector('.mm-mask-detail')).toBeNull();
    });

    it('QUEST-04: keeps one cursor on the page: a tap in another section moves it there', () => {
        const songs: ReferenceSection = {
            id: 'songs',
            title: 'Songs',
            slots: { columns: 2 },
            entries: [{ id: 'lullaby', title: 'Lullaby', item: 'lullaby' }],
        };
        const r = render(
            <ReferenceSections
                sections={[stones, songs]}
                state={state({ inventory: ['emerald'] })}
                ctx={{}}
                isOpen={() => true}
                onToggle={() => undefined}
                guide={guide}
            />,
        );
        r.click(slots(r)[0]);
        r.click(slots(r).find(s => s.title === 'Lullaby'));
        expect(
            slots(r)
                .filter(s => s.className.includes('is-selected'))
                .map(s => s.title),
        ).toEqual(['Lullaby']);
        expect(r.container.querySelectorAll('.mm-mask-detail')).toHaveLength(1);
    });

    it('SPOILERS-11, SPOILERS-13: at level 2 a hidden slot is a "?" whose tap offers Reveal, and a revealed one is drawn', () => {
        const heard: string[] = [];
        const r = renderStones([], 'left', [], k => heard.push(k));
        /* the old Unlocked / All tabs are gone: the level decides */
        expect(r.container.querySelector('[role="tab"]')).toBeNull();
        expect(slots(r)[2]?.className).toContain('is-unseen');
        expect(r.text()).not.toContain('Opal');
        r.click(slots(r)[2]);
        r.click(r.button('Reveal'));
        expect(heard).toEqual(['ref:stones/opal']);
        const shown = renderStones([], 'left', ['ref:stones/opal']);
        expect(slots(shown)[2]?.className).toContain('is-missing');
        expect(shown.text()).toContain('Opal');
        /* level 3 draws it as level 3 always did */
        expect(renderStones([], 'all').text()).toContain('Opal');
    });

    it('marks every slot untracked when the inventory is not read', () => {
        /* unknown, not missing: and a reveal it can't judge isn't hidden either */
        const r = renderStones(undefined, 'all');
        expect(slots(r).filter(s => s.className.includes('is-untracked'))).toHaveLength(3);
        /* SPOILERS-06: below level 3 a reveal that isn't read keeps its entry back */
        expect(slots(renderStones(undefined, 'left'))[2]?.className).toContain('is-unseen');
    });

    it('gives no count while nothing is read, rather than 0', () => {
        const r = renderStones(undefined);
        expect(r.container.querySelector('.ref-acc-badge')).toBeNull();
    });

    it('says the count once, as the badge', () => {
        const r = renderStones(['emerald']);
        expect(r.container.querySelector('.ref-acc-badge')?.textContent).toBe('1/3');
        expect(r.text()).not.toMatch(/of 3 unlocked/);
    });
});

describe("QUEST-08: a slot's picture from the entry's own icon", () => {
    it("draws an entry's icon where no item names one, and the item's when it has both", () => {
        const section: ReferenceSection = {
            ...stones,
            entries: [
                { id: 'gs', title: 'Gold Skulltulas', icon: 'gs_token' },
                { id: 'emerald', title: 'Emerald', item: 'emerald', icon: 'gs_token' },
            ],
        };
        const r = render(
            <ReferenceSections
                sections={[section]}
                state={state({ inventory: [] })}
                ctx={{}}
                isOpen={() => true}
                onToggle={() => undefined}
                guide={guide}
            />,
        );
        expect(slots(r).map(s => s.querySelector('img')?.getAttribute('src'))).toEqual([
            '/icons/gs_token.webp',
            '/icons/emerald.webp',
        ]);
    });
});

describe('QUEST-88: a slot opens its details under its row', () => {
    const five: ReferenceSection = {
        id: 'five',
        title: 'Five',
        slots: { columns: 2 },
        entries: ['a', 'b', 'c', 'd', 'e'].map(id => ({
            id,
            title: id.toUpperCase(),
            item: id,
            where: `Place ${id}`,
        })),
    };
    const draw = () =>
        render(
            underSpoilers(
                <ReferenceSections
                    sections={[five]}
                    state={state({ inventory: ['a', 'b', 'c', 'd', 'e'] })}
                    ctx={{}}
                    isOpen={() => true}
                    onToggle={() => undefined}
                    guide={guide}
                />,
                scopeAt('all'),
            ),
        );
    const order = (r: { container: HTMLElement }) =>
        [...(r.container.querySelector('.mm-mask-grid')?.children ?? [])].map(c =>
            c.classList.contains('slot-details-row')
                ? 'details'
                : (c.getAttribute('data-tile') ?? ''),
        );

    it.each([
        [0, ['a', 'b', 'details', 'c', 'd', 'e'], '25%'],
        [3, ['a', 'b', 'c', 'd', 'details', 'e'], '75%'],
        [4, ['a', 'b', 'c', 'd', 'e', 'details'], '25%'],
    ])('a tap on slot %i puts the details after its row, pointing at it', (tap, want, tip) => {
        const r = draw();
        r.click(slots(r)[tap]);
        expect(order(r)).toEqual(want);
        const details = r.container.querySelector<HTMLElement>('.mm-mask-detail');
        expect(details?.style.getPropertyValue('--actor-tip')).toBe(tip);
        expect(details?.textContent).toContain('Place');
    });
});

describe('QUEST-89: a held-back slot leaks no name; QUEST-88 follows the drawn columns', () => {
    it('says nothing of a held-back slot in any attribute, closed or open', () => {
        const r = renderStones([], 'left');
        const leaks = () => ['opal', 'Opal'].filter(w => r.container.outerHTML.includes(w));
        expect(leaks()).toEqual([]);
        r.click(slots(r)[2]);
        expect(leaks()).toEqual([]);
    });

    it('draws every shown slot with its name, beneath its icon or in the slot', () => {
        const r = renderStones(['emerald'], 'all');
        const names = [...r.container.querySelectorAll('.slot-cell')].map(c => c.textContent);
        expect(names).toEqual(['Emerald', 'Ruby', 'Opal']);
    });

    it('puts the details after the row the browser drew, not the declared one', () => {
        const real = window.getComputedStyle.bind(window);
        vi.spyOn(window, 'getComputedStyle').mockImplementation(el => {
            const style = real(el);
            return el.classList.contains('mm-mask-grid')
                ? new Proxy(style, {
                      get: (t, k): unknown =>
                          k === 'gridTemplateColumns' ? '50px 50px' : Reflect.get(t, k),
                  })
                : style;
        });
        const r = renderStones(['emerald']);
        /* declared three across, drawn two: the first slot's row ends at the second */
        r.click(slots(r)[0]);
        const kids = [...(r.container.querySelector('.mm-mask-grid')?.children ?? [])];
        expect(kids.map(c => c.classList.contains('slot-details-row'))).toEqual([
            false,
            false,
            true,
            false,
        ]);
        vi.restoreAllMocks();
    });
});
