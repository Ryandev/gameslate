import type { ReferenceSection } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../guide-context.js';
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

const renderStones = (inventory: string[] | undefined) =>
    render(
        <ReferenceSections
            sections={[stones]}
            state={state({ inventory })}
            ctx={{}}
            isOpen={() => true}
            onToggle={() => undefined}
            guide={guide}
        />,
    );

const slots = (r: { container: HTMLElement }) => [
    ...r.container.querySelectorAll<HTMLElement>('.mm-mask-slot'),
];

describe('ReferenceSections: a section drawn as slots', () => {
    it('QUEST-06: draws every entry in its place: held, not yet, and blank while hidden', () => {
        const r = renderStones(['emerald']);
        expect(
            slots(r).map(s => s.className.match(/is-(owned|missing|untracked|blank)/)?.[1]),
        ).toEqual(['owned', 'missing', 'blank']);
        /* the hidden one gives nothing away */
        expect(r.text()).not.toContain('Opal');
        expect(slots(r)[0]?.querySelector('img')?.getAttribute('src')).toBe('/icons/emerald.webp');
        expect(slots(r)[1]?.textContent).toBe('Ruby');
    });

    it('QUEST-02: names a slot under its icon, since icons can look alike (every song is a note)', () => {
        const r = renderStones(['emerald']);
        const names = [...r.container.querySelectorAll('.slot-name')].map(n => n.textContent);
        /* the emerald has an icon; the ruby shows its name in the slot, and the opal is hidden */
        expect(names).toEqual(['Emerald']);
        expect(slots(r)[1]?.textContent).toBe('Ruby');
    });

    it('QUEST-05, QUEST-07: opens a tapped slot below the grid with where, uses and its sequence; a second tap closes it', () => {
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

    it('QUEST-03: shows a hidden slot once the player asks to see all', () => {
        const r = renderStones([]);
        expect([...r.container.querySelectorAll('[role="tab"]')].map(t => t.textContent)).toEqual([
            'Unlocked',
            'All',
        ]);
        r.click(r.button(/^All$/));
        expect(r.button(/^All$/)?.getAttribute('aria-selected')).toBe('true');
        expect(slots(r)[2]?.className).toContain('is-missing');
        expect(r.text()).toContain('Opal');
    });

    it('marks every slot untracked when the inventory is not read', () => {
        /* unknown, not missing: and a reveal it can't judge isn't hidden either */
        const r = renderStones(undefined);
        expect(slots(r).filter(s => s.className.includes('is-untracked'))).toHaveLength(3);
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
