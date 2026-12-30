import type { ReferenceEntry } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { EntryDetails } from './EntryDetails.js';

const guide = stubGuide({});
const entry: ReferenceEntry = {
    id: 'e',
    title: 'E',
    rows: [
        { label: 'Plain', detail: 'always' },
        { label: 'Secret', detail: 'later', revealWhen: { has: 'wolf' } },
    ],
};
const labels = (s: ReturnType<typeof state> | null) => {
    const r = render(<EntryDetails entry={entry} state={s} ctx={{}} guide={guide} />);
    return [...r.container.querySelectorAll('.quickref-row-lbl')].map(n => n.textContent);
};

describe('PADREF-34: a row held back is held back in the text list too', () => {
    it('shows a row whose revealWhen is met, and the rows without one', () => {
        expect(labels(state({ inventory: ['wolf'] }))).toEqual(['Plain', 'Secret']);
    });
    it('drops a row whose revealWhen is unmet', () => {
        expect(labels(state({ inventory: [] }))).toEqual(['Plain']);
    });
    it('drops it while nothing is read (unknown never reveals)', () => {
        expect(labels(null)).toEqual(['Plain']);
    });
});
