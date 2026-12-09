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

describe('ChecklistSheet', () => {
    it('ITEMS-07: counts only the missing rows as still to find, not the untracked ones', () => {
        const r = render(
            <ChecklistSheet
                set={SET}
                entries={ENTRIES}
                state={state({ flags: { got: true, gone: false } })}
                locationName={e => e.name}
                currentLocationName={undefined}
                findWayfind={() => null}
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
