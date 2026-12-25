import type { ActorFilter, SpoilerLevel } from '@gameslate/sdk';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import type { ActorNotes } from '../notes/actorNotes.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ActorSection } from './ActorSection.js';

/* QUEST-23: the counts of those kept back are of the whole list, never of the chips' group. */

const FILTERS: ActorFilter[] = [
    {
        id: 'kind',
        label: 'Kind',
        choices: [
            { id: 'boss', label: 'Bosses' },
            { id: 'common', label: 'Common' },
        ],
    },
];

const NOTES: ActorNotes = {
    drac: { name: 'Dracula', seenWhen: { flag: 'drac' }, filters: { kind: ['boss'] } },
    lich: { name: 'Lich', seenWhen: { flag: 'lich' }, filters: { kind: ['boss'] } },
    claw: { name: 'Claw', filters: { kind: ['boss'] } },
    bat: { name: 'Bat', seenWhen: { flag: 'bat' }, filters: { kind: ['common'] } },
    zombie: { name: 'Zombie', seenWhen: { flag: 'zombie' }, filters: { kind: ['common'] } },
};

function list(level: SpoilerLevel, flags: Record<string, boolean>) {
    const s = state({ flags });
    return render(
        underSpoilers(
            <ActorSection
                section={{ id: 'enemies', title: 'Enemies', filters: FILTERS }}
                notes={NOTES}
                state={s}
                open
                onToggle={() => undefined}
                pictureSrc={() => null}
            />,
            scopeAt(level, { state: s }),
        ),
    );
}
/* sets the search box's value the way typing does */
function typeInto(container: HTMLElement, value: string) {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]');
    if (!input) throw new Error('the list has a search box');
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    act(() => {
        descriptor?.set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
const kept = (r: ReturnType<typeof list>) =>
    [...r.container.querySelectorAll('.actor-kept')].map(e => e.textContent);
const names = (r: ReturnType<typeof list>) =>
    [...r.container.querySelectorAll('.guide-entry-title')].map(e => e.textContent);

describe('QUEST-23: the counts of those kept back are of the whole list, shown only unfiltered', () => {
    const flags = { drac: false, lich: false, bat: false, zombie: true };

    it("QUEST-23: the whole list's counts are left out while a chip or a search is on", () => {
        const r = list('left', flags);
        const whole = ['Not met yet: 3', 'Not tracked: 1'];
        expect(kept(r)).toEqual(whole);
        r.click(r.button('Bosses'));
        expect(kept(r)).toEqual([]);
        r.click(r.button('Common'));
        expect(names(r)).toEqual(['Zombie']);
        expect(kept(r)).toEqual([]);
        r.click(r.button('All'));
        expect(kept(r)).toEqual(whole);
    });

    it('QUEST-23: a search typed leaves the counts out too, and clearing it brings them back', () => {
        const r = list('left', flags);
        typeInto(r.container, 'zom');
        expect(names(r)).toEqual(['Zombie']);
        expect(kept(r)).toEqual([]);
        typeInto(r.container, '');
        expect(kept(r)).toEqual(['Not met yet: 3', 'Not tracked: 1']);
    });

    it('QUEST-23: the "more not met yet" notice follows the chips, not the whole list', () => {
        /* only the Dracula, a boss, is unmet; the common ones are met */
        const r = list('found', { drac: false, lich: true, bat: true, zombie: true });
        expect(r.text()).toContain('More not met yet');
        r.click(r.button('Common'));
        expect(r.text()).not.toContain('More not met yet');
        r.click(r.button('Bosses'));
        expect(r.text()).toContain('More not met yet');
    });
});
