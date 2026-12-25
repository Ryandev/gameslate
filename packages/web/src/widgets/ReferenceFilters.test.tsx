import { guardNotNull } from '@gameslate/sdk';
import type { ReferenceSection, SpoilerLevel } from '@gameslate/sdk';
import { act } from 'react';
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
