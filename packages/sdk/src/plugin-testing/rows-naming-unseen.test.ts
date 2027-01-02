import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue.js';
import type { GameState } from '../types.js';
import { newGame } from './play-state.js';
import { rowsNamingUnseen } from './rows-naming-unseen.js';

const pack = (): Catalogue => ({
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [
        {
            id: 'shops',
            title: 'Shops',
            entries: [
                {
                    id: 'weapons',
                    title: 'Weapon shops',
                    rows: [
                        {
                            label: 'Kippo Village',
                            detail: 'Shop, 10 GP',
                            revealWhen: { flag: 'story' },
                        },
                        { label: 'Somewhere', detail: 'Sells a rusty sword' },
                        {
                            label: 'Hidden',
                            detail: 'Shop in Kippo Village',
                            revealWhen: { flag: 'later' },
                        },
                    ],
                },
            ],
        },
    ],
    chips: [],
    pinRules: [],
});

const at = (cat: Catalogue, edit: (state: GameState) => void): GameState => {
    const state = newGame(cat);
    edit(state);
    return state;
};

describe('TEMPLATE-38: rowsNamingUnseen', () => {
    it('names a drawn row whose text names a place not visited, and says what it looked at', () => {
        const cat = pack();
        const state = at(cat, draft => {
            draft.flags = { ...draft.flags, story: true };
        });
        const found = rowsNamingUnseen(cat, [
            { name: 'after the story step', state, unvisitedAreas: ['Kippo Village'] },
        ]);
        expect(found.problems).toEqual([
            'after the story step: Weapon shops row "Kippo Village" names "Kippo Village", which the chat holds back in this state',
        ]);
        expect(found.rows).toBe(2);
    });

    it('does not name a row that is not drawn, nor a place that was visited', () => {
        const cat = pack();
        const start = at(cat, () => undefined);
        const none = rowsNamingUnseen(cat, [
            { name: 'start', state: start, unvisitedAreas: ['Kippo Village'] },
        ]);
        expect(none.problems).toEqual([]);
        expect(none.rows).toBe(1);
        const story = at(cat, draft => {
            draft.flags = { ...draft.flags, story: true };
        });
        expect(rowsNamingUnseen(cat, [{ name: 'visited', state: story }]).problems).toEqual([]);
    });

    it('looks at no row of an entry the level still holds back: a "?" opens on none', () => {
        const held = (revealWhen: { ref: string }): Catalogue => {
            const cat = pack();
            const [section] = cat.reference;
            const [entry] = section?.entries ?? [];
            if (!section || !entry) throw new Error('no entry');
            const conditions = { met: { flag: 'met' } };
            return {
                ...cat,
                conditions,
                reference: [{ ...section, entries: [{ ...entry, revealWhen }] }],
            };
        };
        const cat = held({ ref: 'met' });
        const sampleAt = (met: boolean) => ({
            name: 'x',
            state: at(cat, draft => {
                draft.flags = { ...draft.flags, story: true, met };
            }),
            unvisitedAreas: ['Kippo Village'],
        });
        expect(rowsNamingUnseen(cat, [sampleAt(false)]).rows).toBe(0);
        expect(rowsNamingUnseen(cat, [sampleAt(true)]).problems).toHaveLength(1);
    });

    it('judges at the level given: the last level holds nothing back', () => {
        const cat = pack();
        const state = at(cat, draft => {
            draft.flags = { ...draft.flags, story: true };
        });
        const sample = { name: 'x', state, unvisitedAreas: ['Kippo Village'] };
        expect(rowsNamingUnseen(cat, [sample]).problems).toHaveLength(1);
        expect(rowsNamingUnseen(cat, [sample], { level: 'all' }).problems).toEqual([]);
    });

    it('lets a name the game gives from the start be said (TEMPLATE-38, allowedNames)', () => {
        const cat = pack();
        const state = at(cat, draft => {
            draft.flags = { ...draft.flags, story: true };
        });
        const sample = { name: 'x', state, unvisitedAreas: ['Kippo Village'] };
        expect(rowsNamingUnseen(cat, [sample]).problems).toHaveLength(1);
        const allowed = rowsNamingUnseen(cat, [sample], { allowedNames: ['Kippo Village'] });
        expect(allowed.rows).toBe(2);
        expect(allowed.problems).toEqual([]);
    });

    it('says so when it found no drawn row', () => {
        const cat: Catalogue = { ...pack(), reference: [] };
        const found = rowsNamingUnseen(cat, [{ name: 'a', state: newGame(cat) }]);
        expect(found.said).toContain('found no drawn row');
    });
});
