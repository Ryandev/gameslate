import type { ActorFilter } from '@mabelguide/sdk';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    centredScroll,
    drawnFilters,
    heldChoices,
    pickChoice,
    type FilterPicks,
} from './actorFilters.js';
import { state } from '../testing/fixtures.js';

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

const keep = { locationId: 'keep', flags: {} };
const held = (picks: FilterPicks) => heldChoices(FILTERS, picks, { level: 'all' }, state(keep));

describe('one chip is held at a time (QUEST-23, QUEST-65)', () => {
    it('QUEST-65: the place the player is in is held only until the first tap, All included', () => {
        expect(held({})).toEqual({ area: 'keep' });
        expect(held(pickChoice(FILTERS, null))).toEqual({});
        const boss = pickChoice(FILTERS, { filterId: 'kind', choiceId: 'boss' });
        expect(held(boss)).toEqual({ kind: 'boss' });
    });

    it('QUEST-23: a tap takes the place of the choice before it, whatever its kind', () => {
        const place = pickChoice(FILTERS, { filterId: 'area', choiceId: 'keep' });
        expect(place).toEqual({ kind: null, area: 'keep' });
        expect(held(place)).toEqual({ area: 'keep' });
    });

    it('QUEST-23: the places come before the other kinds, in the order declared', () => {
        const all = [{ filters: { kind: ['boss'], area: ['keep'] } }];
        expect(drawnFilters(FILTERS, all).map(f => f.id)).toEqual(['area', 'kind']);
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
        expect(phone?.[1]).toMatch(/margin:\s*-4px -4px/);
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

describe('a choice that stands for several places (QUEST-99)', () => {
    const MANY: ActorFilter[] = [
        {
            id: 'area',
            label: 'Area',
            startsOnHere: true,
            choices: [{ id: 'tower', label: 'Tower', locationIds: ['tower', 'tower_top'] }],
        },
    ];
    const at = (locationId: string) =>
        heldChoices(MANY, {}, { level: 'all' }, state({ locationId, flags: {} }));

    it('QUEST-99: the list opens on the choice when the player is in any of its places', () => {
        expect(at('tower')).toEqual({ area: 'tower' });
        expect(at('tower_top')).toEqual({ area: 'tower' });
        expect(at('moat')).toEqual({});
    });

    it('QUEST-99: Ref draws it among the places, before the other kinds', () => {
        const kind: ActorFilter = { id: 'kind', label: 'Kind', choices: [{ id: 'b', label: 'B' }] };
        const noStart: ActorFilter = {
            id: 'area',
            label: 'Area',
            choices: [{ id: 'tower', label: 'Tower', locationIds: ['tower'] }],
        };
        const all = [{ filters: { kind: ['b'], area: ['tower'] } }];
        expect(drawnFilters([kind, noStart], all).map(f => f.id)).toEqual(['area', 'kind']);
    });
});
