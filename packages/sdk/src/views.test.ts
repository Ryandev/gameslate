import { describe, expect, it } from 'vitest';
import { PackViewsSchema, StatusStripViewSchema, TimelineViewSchema } from './views.js';

describe('StatusStripViewSchema', () => {
    it.each([
        ['detail alone', { label: 'E1M1', detail: 'Kills 3/24' }, true],
        [
            'detail and its shorthand',
            { label: 'E1M1', detail: 'Kills 3/24', detailShort: 'K 3/24' },
            true,
        ],
        ['neither', { label: 'E1M1' }, true],
        /* review fix: a shorthand of nothing would show on a phone and vanish on a tablet */
        ['a shorthand without detail', { label: 'E1M1', detailShort: 'K 3/24' }, false],
    ])('%s: accepted %s', (_name, strip, ok) => {
        expect(StatusStripViewSchema.safeParse(strip).success).toBe(ok);
    });

    it('refuses the views a pack sends when its strip has a shorthand without detail', () => {
        const views = {
            facts: [],
            statusStrip: { label: 'E1M1', detailShort: 'K' },
            timelines: [],
        };
        expect(PackViewsSchema.safeParse(views).success).toBe(false);
    });
});

describe('TimelineViewSchema', () => {
    /* review fix: detailShort landed on timeline entries too, where nothing renders it */
    it('has no shorthand on its entries', () => {
        const entry = { id: 'a', title: 'A', when: 'Day 1', detailShort: 'x', status: 'now' };
        const parsed = TimelineViewSchema.parse({ id: 't', title: 'T', entries: [entry] });
        expect(parsed.entries[0]).not.toHaveProperty('detailShort');
    });
});
