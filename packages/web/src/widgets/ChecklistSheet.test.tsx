import type { CollectibleEntry, CollectibleSet } from '@gameslate/sdk';

import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { ChecklistSheet } from './ChecklistSheet.js';

const SET: CollectibleSet = { id: 'jars', title: 'Jars', noun: 'jar' };
const ENTRIES: CollectibleEntry[] = [
    { id: 'got', name: 'Got it', collectedBy: { flag: 'got' } },
    { id: 'gone', name: 'Not yet', collectedBy: { flag: 'gone' } },
    /* no flag the game sets: unknown, not missing */
    { id: 'unknown', name: 'Who knows' },
];

function sheet(
    opts: { hideNotFound?: boolean; hideFound?: boolean } = {},
    flags = { got: true, gone: false },
) {
    return render(
        <ChecklistSheet
            set={SET}
            entries={ENTRIES}
            state={state({ flags })}
            locationName={e => `${e.name} place`}
            currentLocationName={undefined}
            findWayfind={() => null}
            hideNotFound={opts.hideNotFound ?? false}
            hideFound={opts.hideFound ?? false}
            onAsk={() => undefined}
            onClose={() => undefined}
        />,
    );
}

const names = (r: ReturnType<typeof sheet>) =>
    [...r.container.querySelectorAll('.collect-name')].map(e => e.textContent);
const headings = (r: ReturnType<typeof sheet>) =>
    [...r.container.querySelectorAll('.collect-group .sec-kicker > span:first-child')].map(
        e => e.textContent,
    );

describe('ChecklistSheet', () => {
    it("ITEMS-21: with items not found hidden, names the found and the unread, counts the rest, and keeps the set's count", () => {
        const r = sheet({ hideNotFound: true });
        expect(names(r)).toEqual(['Got it', 'Who knows']);
        expect(headings(r)).toEqual(['Got it place', 'Who knows place']);
        expect(r.text()).not.toContain('Not yet');
        expect(r.container.querySelector('.collect-hidden-note')?.textContent).toBe(
            '1 more not found yet',
        );
        expect(r.container.querySelector('.collect-sub')?.textContent).toBe(
            '1/3 collected · 1 not tracked',
        );
        /* the Missing/All filter isn't offered while an option decides */
        expect(r.button('Missing')).toBeUndefined();
        expect(r.button('All')).toBeUndefined();
        expect(r.container.querySelector('.quickref-count-label')).toBeNull();
    });

    it('ITEMS-21: nothing found and all hidden: the count, never "Nothing left to find"', () => {
        const r = sheet({ hideNotFound: true }, { got: false, gone: false });
        expect(names(r)).toEqual(['Who knows']);
        expect(r.container.querySelector('.collect-hidden-note')?.textContent).toBe(
            '2 more not found yet',
        );
        expect(r.text()).not.toContain('Nothing left to find');
    });

    it('ITEMS-21: with nothing hidden, no count line', () => {
        expect(sheet().container.querySelector('.collect-hidden-note')).toBeNull();
        expect(
            sheet({ hideFound: true }).container.querySelector('.collect-hidden-note'),
        ).toBeNull();
    });

    it("ITEMS-22: with items found hidden, the found row leaves and the set's count stays", () => {
        const r = sheet({ hideFound: true });
        expect(names(r)).toEqual(['Not yet', 'Who knows']);
        expect(r.container.querySelector('.collect-sub')?.textContent).toBe(
            '1/3 collected · 1 not tracked',
        );
        expect(r.button('All')).toBeUndefined();
        /* everything found: nothing left, and it says so */
        const done = render(
            <ChecklistSheet
                set={SET}
                entries={ENTRIES.slice(0, 1)}
                state={state({ flags: { got: true } })}
                locationName={e => e.name}
                currentLocationName={undefined}
                findWayfind={() => null}
                hideNotFound={false}
                hideFound
                onAsk={() => undefined}
                onClose={() => undefined}
            />,
        );
        expect(done.text()).toContain('Nothing left to find');
    });

    it('ITEMS-07: counts only the missing rows as still to find, not the untracked ones', () => {
        const r = render(
            <ChecklistSheet
                set={SET}
                entries={ENTRIES}
                state={state({ flags: { got: true, gone: false } })}
                locationName={e => e.name}
                currentLocationName={undefined}
                findWayfind={() => null}
                hideNotFound={false}
                hideFound={false}
                onAsk={() => undefined}
                onClose={() => undefined}
            />,
        );
        expect(r.container.querySelector('.quickref-count-label')?.textContent).toBe(
            '1 still to find',
        );
        expect(r.container.querySelector('.collect-sub')?.textContent).toBe(
            '1/3 collected · 1 not tracked',
        );
    });
});
