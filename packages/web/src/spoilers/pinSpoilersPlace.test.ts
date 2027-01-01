import type { GameManifest, MapLandmark, NextGoal, SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { pin, state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import { pinSpoilerView, unseenPin } from './pinSpoilers.js';

/* MAP-511 (#794): a pin that opens a place is a spoiler until the place is reached, with nothing
 * set by the plugin; Next names it at "Where to go next"; an exit keeps its own rule. */

/* the game names its places, so a pin labelled with one is held back by name too (SPOILERS-12) */
const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: ['location'],
    locations: {
        meadow: { name: 'Sacred Meadow' },
        mountain: { name: 'Death Mountain' },
        crater: { name: 'Crater' },
        sea: { name: 'Sea' },
    },
    items: {},
};
const at = state({ locationId: 'meadow', position: null });
const NEXT: NextGoal = { locationId: 'mountain', pinId: 'goal' };
const view = (
    lm: MapLandmark,
    level: SpoilerLevel,
    over: { visited?: string[]; here?: string; next?: NextGoal | null } = {},
) =>
    pinSpoilerView(lm, 'world', {
        scope: scopeAt(level, {
            state: at,
            manifest,
            visited: over.visited ?? [],
            here: over.here ?? 'meadow',
            nextGoal: over.next ?? null,
        }),
        state: at,
        pinRules: [],
        manualDoneForGame: undefined,
        pinCategories: undefined,
    });

const door = (extra: Partial<MapLandmark> = {}) =>
    pin('door', {
        kind: 'entry',
        label: 'Death Mountain',
        opensPlace: 'mountain',
        ...extra,
    } as never);
const exit = pin('exit', {
    kind: 'exit',
    label: 'Cave mouth',
    opensPlace: 'mountain',
} as never);
const shown = (v: string) => v === 'shown';

describe('MAP-511: the pin of a place that is not reached', () => {
    const levels: SpoilerLevel[] = ['found', 'left', 'all'];
    /* which levels draw the name of the pin, by what is true of it */
    const table: Array<{
        name: string;
        reached?: boolean;
        next?: boolean;
        exit?: boolean;
        named: SpoilerLevel[];
    }> = [
        { name: 'not reached', named: ['all'] },
        { name: 'not reached, Next marks it', next: true, named: ['left', 'all'] },
        { name: 'reached', reached: true, named: ['found', 'left', 'all'] },
        { name: 'reached, Next marks it', reached: true, next: true, named: levels },
        { name: 'an exit, not reached', exit: true, named: levels },
        { name: 'an exit, Next marks it', exit: true, next: true, named: levels },
    ];
    it.each(table)('$name: named at $named', row => {
        for (const level of levels) {
            const v = view(row.exit ? exit : door(), level, {
                visited: row.reached ? ['mountain'] : [],
                next: row.next ? NEXT : null,
            });
            expect(shown(v), `${row.name} at ${level} was ${v}`).toBe(row.named.includes(level));
        }
    });

    it('is drawn where the player is in the place, or the save reached it', () => {
        expect(shown(view(door(), 'found', { here: 'mountain' }))).toBe(true);
    });

    it('goes back to "?" when Next moves on', () => {
        expect(shown(view(door(), 'left', { next: NEXT }))).toBe(true);
        expect(shown(view(door(), 'left', { next: { ...NEXT, locationId: 'sea' } }))).toBe(false);
    });

    it('is named by Next through the place it stands for', () => {
        const stands = pin('door', {
            kind: 'entry',
            label: 'Death Mountain',
            opensPlace: 'mountain',
            standsFor: ['crater'],
        } as never);
        expect(shown(view(stands, 'left', { next: { ...NEXT, locationId: 'crater' } }))).toBe(true);
        expect(shown(view(stands, 'found', { next: { ...NEXT, locationId: 'crater' } }))).toBe(
            false,
        );
    });

    it('an area set to the same place behaves the same, Next exception included', () => {
        const same = door({ area: 'mountain' });
        expect(shown(view(same, 'found'))).toBe(false);
        expect(shown(view(same, 'left'))).toBe(false);
        expect(shown(view(same, 'left', { next: NEXT }))).toBe(true);
        expect(shown(view(same, 'found', { next: NEXT }))).toBe(false);
    });

    it('an exit whose area is the place it opens keeps the rule it has: Next does not name it', () => {
        const same = pin('exit', {
            kind: 'exit',
            label: 'Cave mouth',
            opensPlace: 'mountain',
            area: 'mountain',
        } as never);
        expect(shown(view(same, 'left', { next: NEXT }))).toBe(false);
        expect(shown(view(same, 'left', { visited: ['mountain'] }))).toBe(true);
    });

    it('an area naming another place keeps its own rule, whatever Next says', () => {
        const other = door({ area: 'cellar', label: 'Gate' });
        expect(shown(view(other, 'left', { next: NEXT }))).toBe(false);
        expect(shown(view(other, 'left', { visited: ['cellar'] }))).toBe(true);
        expect(shown(view(other, 'left', { visited: ['mountain'] }))).toBe(false);
    });

    it('standsFor alone reveals nothing and hides nothing', () => {
        const only = pin('door', { kind: 'entry', standsFor: ['mountain'] } as never);
        for (const level of levels) expect(shown(view(only, level))).toBe(true);
    });

    it('a "?" pin keeps the places it opens and stands for, which name nothing', () => {
        const held = unseenPin(door({ standsFor: ['crater'] }));
        expect(held).toMatchObject({ label: '?', opensPlace: 'mountain', standsFor: ['crater'] });
    });

    it('MAP-511: the exact view of an unreached place pin, by level and Next', () => {
        const views = (next: NextGoal | null) => levels.map(l => view(door(), l, { next }));
        expect(views(null)).toEqual(['withheld', 'masked', 'shown']);
        expect(views(NEXT)).toEqual(['withheld', 'shown', 'shown']);
    });
});

describe('MAP-572: a way out to a reached place is named, whatever its name holds', () => {
    /* "Mountain" is a place of its own, not reached, so "Death Mountain" names it */
    const both: GameManifest = {
        ...manifest,
        locations: { ...manifest.locations, peak: { name: 'Mountain' } },
    };
    const wayOut = (over: Partial<MapLandmark>) =>
        pin('exit', { kind: 'exit', label: 'Exit to Death Mountain', ...over } as never);
    const viewAt = (lm: MapLandmark, visited: string[], level: SpoilerLevel = 'left') =>
        pinSpoilerView(lm, 'world', {
            scope: scopeAt(level, { state: at, manifest: both, visited, here: 'meadow' }),
            state: at,
            pinRules: [],
            manualDoneForGame: undefined,
            pinCategories: undefined,
        });

    it.each([{ opensPlace: 'mountain' }, { area: 'mountain' }])('by %j', leads => {
        expect(viewAt(wayOut(leads), ['mountain'])).toBe('shown');
        expect(viewAt(wayOut(leads), ['mountain'], 'found')).toBe('shown');
        expect(viewAt(wayOut(leads), [])).toBe('masked');
    });

    it('but one whose label names something else unseen stays a "?"', () =>
        expect(
            viewAt(
                wayOut({ opensPlace: 'mountain', label: 'Exit to Death Mountain, by the Sea' }),
                ['mountain'],
            ),
        ).toBe('masked'));

    /* SPOILERS-87: "Death Mountain" is a reached place's name, so it no longer holds "Mountain" back;
     * the pin's own label holds it where no longer known name covers it */
    it('and a pin that is no way out keeps its rule', () =>
        expect(viewAt(door({ label: 'Mountain pass' }), ['mountain'])).toBe('masked'));
    it("SPOILERS-87: a label that is only a reached place's longer name holds nothing back", () =>
        expect(viewAt(door(), ['mountain'])).toBe('shown'));
});
