import { guardNotNull } from '@gameslate/sdk';
import type { ReferenceSection, SpoilerLevel } from '@gameslate/sdk';
import { act, useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ReferenceSections } from './ReferenceSections.js';

/* QUEST-62, QUEST-63: the chips and the search above a catalogue Ref section's rows. */

const SECTION: ReferenceSection = {
    id: 'enemies',
    title: 'Enemies',
    filters: [
        {
            id: 'kind',
            label: 'Kind',
            choices: [
                { id: 'boss', label: 'Bosses' },
                { id: 'common', label: 'Common' },
                { id: 'late', label: 'Late', revealWhen: { flag: 'late_seen' } },
            ],
        },
    ],
    entries: [
        { id: 'drac', title: 'Dracula', summary: 'x', filters: { kind: ['boss'] } },
        { id: 'bat', title: 'Bat', summary: 'x', filters: { kind: ['common'] } },
        { id: 'zombie', title: 'Zombie', summary: 'x', filters: { kind: ['common', 'late'] } },
        { id: 'plain', title: 'Plain', summary: 'x' },
    ],
};

const guide: GuideContext = {
    iconFor: () => null,
    iconSrc: () => null,
    itemLabel: id => id,
    pinHere: () => null,
    routeTo: () => undefined,
    locationName: () => undefined,
    isHere: () => false,
    ask: () => undefined,
    keyNames: [],
};

function list(section: ReferenceSection, level: SpoilerLevel = 'all', flags = {}) {
    const s = state({ flags });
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
}
function typeInto(container: HTMLElement, value: string) {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]');
    guardNotNull(input, 'the section has a search box');
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    act(() => {
        descriptor?.set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
const names = (r: { container: HTMLElement }) =>
    [...r.container.querySelectorAll('.guide-entry-title')].map(e => e.textContent);

describe('a pick lets go of a place held on its own (QUEST-65)', () => {
    const placed: ReferenceSection = {
        ...SECTION,
        filters: [
            ...(SECTION.filters ?? []),
            {
                id: 'area',
                label: 'Area',
                startsOnHere: true,
                choices: [{ id: 'keep', label: 'Keep', locationId: 'keep' }],
            },
        ],
        entries: SECTION.entries.map(e => ({
            ...e,
            filters: { ...e.filters, ...(e.id === 'drac' ? {} : { area: ['keep'] }) },
        })),
    };
    function listAt(locationId: string) {
        const s = state({ flags: {}, locationId });
        return render(
            underSpoilers(
                <ReferenceSections
                    sections={[placed]}
                    state={s}
                    ctx={{}}
                    isOpen={() => true}
                    onToggle={() => undefined}
                    guide={guide}
                />,
                scopeAt('all', { state: s }),
            ),
        );
    }

    it('QUEST-65: Bosses lists the bosses in a place with none; a tapped place stays', () => {
        const auto = listAt('keep');
        expect(names(auto)).toEqual(['Bat', 'Zombie', 'Plain']);
        auto.click(auto.button('Bosses'));
        expect(names(auto)).toEqual(['Dracula']);
        const tapped = listAt('keep');
        tapped.click(tapped.button('Keep'));
        tapped.click(tapped.button('Bosses'));
        expect(names(tapped)).toEqual([]);
    });
});

describe('a Ref section with filters (QUEST-62)', () => {
    it('QUEST-62: draws the chips and narrows its rows by a choice', () => {
        const r = list(SECTION);
        expect(names(r)).toEqual(['Dracula', 'Bat', 'Zombie', 'Plain']);
        r.click(r.button('Bosses'));
        expect(names(r)).toEqual(['Dracula']);
    });

    it('QUEST-62: a search narrows by title and an empty result says what is on', () => {
        const r = list(SECTION);
        expect(r.container.querySelector('input[type="search"]')?.getAttribute('aria-label')).toBe(
            'Search Enemies',
        );
        typeInto(r.container, 'zom');
        expect(names(r)).toEqual(['Zombie']);
        r.click(r.button('Bosses'));
        expect(names(r)).toEqual([]);
        expect(r.container.querySelector('.actor-none')?.textContent).toBe(
            'Nothing matches Kind: Bosses, "zom".',
        );
    });

    it('QUEST-62: a section naming no filters draws no chips', () => {
        const r = list({ ...SECTION, filters: undefined });
        expect(r.container.querySelector('.actor-filters')).toBeNull();
        expect(names(r)).toHaveLength(4);
    });
});

describe('what is offered (QUEST-63)', () => {
    it('QUEST-63: below Everything, a choice whose condition is not met is not offered', () => {
        const chipTexts = (r: ReturnType<typeof list>) =>
            [...r.container.querySelectorAll('.actor-chip')].map(e => e.textContent);
        expect(chipTexts(list(SECTION, 'left', { late_seen: false }))).toEqual([
            'All',
            'Bosses',
            'Common',
        ]);
        expect(chipTexts(list(SECTION, 'left', { late_seen: true }))).toContain('Late');
        expect(chipTexts(list(SECTION, 'all', { late_seen: false }))).toContain('Late');
    });

    it('QUEST-63: a search never matches a row whose name is kept back', () => {
        const hidden: ReferenceSection = {
            ...SECTION,
            entries: [
                ...SECTION.entries,
                {
                    id: 'secret',
                    title: 'Secretfiend',
                    summary: 'x',
                    filters: { kind: ['boss'] },
                    revealWhen: { flag: 'never' },
                },
            ],
        };
        const r = list(hidden, 'left', { never: false });
        /* without a search, the held-back row is there as an unseen row */
        expect(r.container.querySelectorAll('[data-unseen]')).toHaveLength(1);
        typeInto(r.container, 'secretfiend');
        expect(r.container.querySelectorAll('[data-unseen]')).toHaveLength(0);
        expect(names(r)).toEqual([]);
    });
});

describe('a held chip over rows that are kept back (QUEST-63)', () => {
    const withSecret = (kind: string[]): ReferenceSection => ({
        ...SECTION,
        entries: [
            ...SECTION.entries,
            {
                id: 'secret',
                title: 'Secretfiend',
                summary: 'x',
                filters: { kind },
                revealWhen: { flag: 'never' },
            },
        ],
    });
    const chipTexts = (r: ReturnType<typeof list>) =>
        [...r.container.querySelectorAll('.actor-chip')].map(e => e.textContent);

    it('QUEST-63: a held chip draws no "?" row for a masked row in it', () => {
        const r = list(withSecret(['boss']), 'left', { never: false });
        expect(r.container.querySelectorAll('[data-unseen]')).toHaveLength(1);
        r.click(r.button('Bosses'));
        expect(names(r)).toEqual(['Dracula']);
        expect(r.container.querySelectorAll('[data-unseen]')).toHaveLength(0);
    });

    it('QUEST-63: chips that leave only a masked row say nothing matches, drawing none', () => {
        const two: ReferenceSection = {
            ...SECTION,
            filters: [
                ...(SECTION.filters ?? []),
                {
                    id: 'area',
                    label: 'Area',
                    choices: [
                        { id: 'keep', label: 'Keep' },
                        { id: 'cave', label: 'Cave' },
                    ],
                },
            ],
            entries: [
                {
                    id: 'a',
                    title: 'Alpha',
                    summary: 'x',
                    filters: { kind: ['boss'], area: ['keep'] },
                },
                {
                    id: 'b',
                    title: 'Beta',
                    summary: 'x',
                    filters: { kind: ['common'], area: ['cave'] },
                },
                {
                    id: 's',
                    title: 'Secretfiend',
                    summary: 'x',
                    filters: { kind: ['boss'], area: ['cave'] },
                    revealWhen: { flag: 'never' },
                },
            ],
        };
        const r = list(two, 'left', { never: false });
        r.click(r.button('Bosses'));
        r.click(r.button('Cave'));
        expect(names(r)).toEqual([]);
        expect(r.container.querySelectorAll('[data-unseen]')).toHaveLength(0);
        expect(r.container.querySelector('.actor-none')?.textContent).toBe(
            'Nothing matches Kind: Bosses, Area: Cave.',
        );
    });

    it('QUEST-63: a filter whose only members are masked rows is not drawn', () => {
        const base = withSecret(['boss']);
        const section: ReferenceSection = {
            ...base,
            filters: [
                ...(base.filters ?? []),
                { id: 'area', label: 'Area', choices: [{ id: 'crypt', label: 'Crypt' }] },
            ],
            entries: base.entries.map(e =>
                e.id === 'secret' ? { ...e, filters: { ...e.filters, area: ['crypt'] } } : e,
            ),
        };
        const r = list(section, 'left', { never: false });
        expect(r.container.querySelectorAll('[data-unseen]')).toHaveLength(1);
        expect(chipTexts(r)).not.toContain('Crypt');
        expect(r.container.textContent).not.toContain('Area');
        /* at Everything the row is shown, so its filter is drawn */
        expect(chipTexts(list(section, 'all', {}))).toContain('Crypt');
    });
});

describe('the chips are kept while the page is open (QUEST-62)', () => {
    it('QUEST-62: closing and opening the section keeps the chips and the search', () => {
        function Page() {
            const [open, setOpen] = useState(true);
            return (
                <ReferenceSections
                    sections={[SECTION]}
                    state={state({})}
                    ctx={{}}
                    isOpen={() => open}
                    onToggle={() => setOpen(!open)}
                    guide={guide}
                />
            );
        }
        const r = render(underSpoilers(<Page />, scopeAt('all', { state: state({}) })));
        r.click(r.button('Bosses'));
        expect(names(r)).toEqual(['Dracula']);
        r.click(r.button('Enemies'));
        expect(names(r)).toEqual([]);
        r.click(r.button('Enemies'));
        expect(names(r)).toEqual(['Dracula']);
    });
});
