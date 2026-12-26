import type { ActorFilter } from '@gameslate/sdk';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { centredScroll, pickChoice } from './actorFilters.js';

const FILTERS: ActorFilter[] = [
    {
        id: 'kind',
        label: 'Kind',
        choices: [{ id: 'boss', label: 'Bosses' }],
    },
    {
        id: 'area',
        label: 'Area',
        startsOnHere: true,
        choices: [{ id: 'keep', label: 'Keep', locationId: 'keep' }],
    },
];

describe('a pick lets go of a place held on its own (QUEST-65)', () => {
    it('QUEST-65: a place never tapped is let go by a pick in another filter', () => {
        const next = pickChoice(
            { filters: FILTERS, picks: {}, held: { area: 'keep' } },
            'kind',
            'boss',
        );
        expect(next).toEqual({ kind: 'boss', area: null });
    });

    it('QUEST-65: a place the player tapped stays', () => {
        const next = pickChoice(
            { filters: FILTERS, picks: { area: 'keep' }, held: { area: 'keep' } },
            'kind',
            'boss',
        );
        expect(next).toEqual({ kind: 'boss', area: 'keep' });
    });

    it('QUEST-65: picking All lets go of nothing, and a pick in the place filter itself keeps it', () => {
        const held = { area: 'keep' };
        expect(pickChoice({ filters: FILTERS, picks: {}, held }, 'kind', null)).toEqual({
            kind: null,
        });
        expect(pickChoice({ filters: FILTERS, picks: {}, held }, 'area', 'keep')).toEqual({
            area: 'keep',
        });
    });

    it('QUEST-65: two places held on their own are both let go by a real pick elsewhere', () => {
        const filters: ActorFilter[] = [
            ...FILTERS,
            {
                id: 'zone',
                label: 'Zone',
                startsOnHere: true,
                choices: [{ id: 'z1', label: 'Z1', locationId: 'keep' }],
            },
        ];
        const held = { area: 'keep', zone: 'z1' };
        expect(pickChoice({ filters, picks: {}, held }, 'kind', 'boss')).toEqual({
            kind: 'boss',
            area: null,
            zone: null,
        });
        expect(pickChoice({ filters, picks: {}, held }, 'area', 'keep')).toEqual({
            area: 'keep',
            zone: null,
        });
    });

    it('QUEST-65: a place that was not held (the player is elsewhere) is left untouched', () => {
        expect(pickChoice({ filters: FILTERS, picks: {}, held: {} }, 'kind', 'boss')).toEqual({
            kind: 'boss',
        });
    });
});

describe('the chip row scrolls to the held choice (QUEST-64)', () => {
    it('QUEST-64: the held chip is centred in the row', () => {
        expect(centredScroll({ rowWidth: 300, chipLeft: 500, chipWidth: 100 })).toBe(400);
    });

    it('QUEST-64: a chip already near the start asks for no scroll', () => {
        expect(centredScroll({ rowWidth: 300, chipLeft: 20, chipWidth: 80 })).toBe(0);
    });
});

describe('the chip row on a phone (QUEST-64)', () => {
    const css = readFileSync(join(__dirname, '../styles.css'), 'utf8');
    const phone = /@media \(max-width: 600px\)\s*\{\s*\.actor-filter-row\s*\{([^}]*)\}/.exec(css);

    it('QUEST-64: at 600 px or less the row stays on one line and scrolls sideways', () => {
        expect(phone?.[1]).toMatch(/flex-wrap:\s*nowrap/);
        expect(phone?.[1]).toMatch(/overflow-x:\s*auto/);
    });

    it('QUEST-64: the row has room for its chips focus ring, and takes it back in margin', () => {
        expect(phone?.[1]).toMatch(/padding:\s*4px/);
        expect(phone?.[1]).toMatch(/margin:\s*-4px/);
    });

    it('QUEST-64: the wrapping row of tablets is left as it was', () => {
        expect(/\.actor-filter-row\s*\{[^}]*flex-wrap:\s*wrap/.exec(css)).not.toBeNull();
    });
});

describe('the filter buttons are touch-sized and picked in the selection colours', () => {
    const css = readFileSync(join(__dirname, '../styles.css'), 'utf8');
    const rule = (selector: string): string =>
        new RegExp(`^${selector.replace(/[[\]'.]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm').exec(
            css,
        )?.[1] ?? '';

    it('THEME-05: a filter button is 44 px high and wide, the row itself taller, not a pseudo-element', () => {
        expect(rule('.actor-chip')).toMatch(/min-height:\s*44px/);
        expect(rule('.actor-chip')).toMatch(/min-width:\s*44px/);
    });

    it('THEME-04, MAP-03: the picked button wears the floor buttons selection colours', () => {
        const picked = rule(".actor-chip[aria-pressed='true']");
        expect(picked).toMatch(/background:\s*var\(--active-bg\)/);
        expect(picked).toMatch(/color:\s*var\(--active-ink\)/);
        expect(picked).not.toMatch(/var\(--ink\)|var\(--surface\)/);
    });
});
