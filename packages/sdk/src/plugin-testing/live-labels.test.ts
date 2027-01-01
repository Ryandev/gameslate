import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue.js';
import type { GameState } from '../types.js';
import { liveLabelsHeld } from './live-labels.js';
import { newGame } from './play-state.js';

const pack = (): Catalogue => ({
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [
        {
            id: 'enemies',
            title: 'Enemies',
            entries: [
                /* a boss Ref keeps back until he is beaten */
                {
                    id: 'warden',
                    title: 'Orrin, the warden',
                    revealWhen: { flag: 'warden_beaten' },
                },
                /* an ordinary enemy that counts as met once it is drawn (its entry opens the same moment) */
                { id: 'slime', title: 'Green Slime', revealWhen: { flag: 'slime_seen' } },
            ],
        },
    ],
    chips: [],
    pinRules: [],
});

const at = (cat: Catalogue, edit: (s: GameState) => void): GameState => {
    const state = newGame({
        ...cat,
        missions: [
            { id: 'm', title: 'M', group: 'main', done: { flag: 'warden_beaten' }, steps: [] },
            { id: 'n', title: 'N', group: 'main', done: { flag: 'slime_seen' }, steps: [] },
        ],
    });
    edit(state);
    return state;
};
const mark = (label: string, boss?: true) => ({
    id: label,
    label,
    x: 1,
    y: 2,
    z: 3,
    ...(boss ? { boss } : {}),
});

describe('TEMPLATE-33: liveLabelsHeld', () => {
    it('names a live label that Ref still holds back in the same state, and says what it looked at', () => {
        const cat = pack();
        const state = at(cat, s => {
            s.enemies = [mark('Orrin', true)];
        });
        const found = liveLabelsHeld(cat, [{ name: 'the warden room', state }]);
        expect(found.problems).toEqual([
            'the warden room: enemy "Orrin" names "Orrin, the warden", which Ref or the walkthrough still hold back in this state',
        ]);
        expect(found.marks).toBe(1);
        expect(found.bossStates).toBe(1);
    });

    it('does not flag an enemy whose entry is open in that state, nor a label that names nothing held back', () => {
        const cat = pack();
        const seen = at(cat, s => {
            s.flags = { ...s.flags, slime_seen: true };
            s.enemies = [mark('Green Slime')];
        });
        const plain = at(cat, s => {
            s.enemies = [mark('?', true)];
            s.npcs = [mark('Old Man')];
        });
        const found = liveLabelsHeld(cat, [
            { name: 'slime room', state: seen },
            { name: 'hall', state: plain },
        ]);
        expect(found.problems).toEqual([]);
        expect(found.marks).toBe(3);
    });

    it('names a person too, and the state that holds the name back', () => {
        const cat = pack();
        const state = at(cat, s => {
            s.npcs = [mark('Orrin')];
        });
        expect(liveLabelsHeld(cat, [{ name: 'camp', state }]).problems).toEqual([
            expect.stringContaining('camp: person "Orrin"'),
        ]);
    });

    it('says so when it found no live mark, and when no state has a boss waiting', () => {
        const cat = pack();
        const empty = at(cat, () => undefined);
        expect(liveLabelsHeld(cat, [{ name: 'a', state: empty }]).said).toContain(
            'found no live enemy or person',
        );
        const none = at(cat, s => {
            s.enemies = [mark('Bat')];
        });
        expect(liveLabelsHeld(cat, [{ name: 'a', state: none }]).said).toContain(
            'none of them has a boss waiting',
        );
    });

    it('judges at the level given: the last level holds nothing back, so nothing is named', () => {
        const cat = pack();
        const state = at(cat, s => {
            s.enemies = [mark('Orrin', true)];
        });
        expect(liveLabelsHeld(cat, [{ name: 'x', state }]).problems).toHaveLength(1);
        expect(liveLabelsHeld(cat, [{ name: 'x', state }], { level: 'all' }).problems).toEqual([]);
    });

    it('names a label that gives away a walkthrough step still held back', () => {
        const cat: Catalogue = {
            ...pack(),
            reference: [],
            walkthrough: {
                chapters: [
                    {
                        id: 'c',
                        title: 'The keep',
                        steps: [
                            {
                                id: 's',
                                title: 'Beat Gorvath',
                                text: 'Fight.',
                                done: { flag: 'gorvath' },
                                revealWhen: { flag: 'gorvath_met' },
                            },
                        ],
                    },
                ],
            },
        };
        const state = at(cat, s => {
            s.enemies = [mark('Beat Gorvath')];
        });
        expect(liveLabelsHeld(cat, [{ name: 'keep', state }]).problems).toEqual([
            expect.stringContaining('enemy "Beat Gorvath" names "Beat Gorvath"'),
        ]);
    });

    it('names a label that gives away an enemy the actor notes hold back by seenWhen, and not one that is met (QUEST-10)', () => {
        const cat: Catalogue = { ...pack(), reference: [] };
        const actors = {
            warden: { name: 'Orrin', seenWhen: { flag: 'warden_met' } },
            slime: { name: 'Green Slime', seenWhen: { flag: 'slime_met' } },
        };
        const state = at(cat, s => {
            s.flags = { ...s.flags, slime_met: true };
            s.enemies = [mark('Orrin', true), mark('Green Slime')];
        });
        const found = liveLabelsHeld(cat, [{ name: 'room', state }], { actors });
        expect(found.problems).toEqual([expect.stringContaining('enemy "Orrin" names "Orrin"')]);
        expect(liveLabelsHeld(cat, [{ name: 'room', state }]).said).toContain(
            'no actor notes were given',
        );
        const safe: Catalogue = {
            ...cat,
            actorNotes: { file: 'a.json', reference: { id: 'e', title: 'E', namesSafe: true } },
        };
        expect(liveLabelsHeld(safe, [{ name: 'room', state }], { actors }).problems).toEqual([]);
    });

    it('QUEST-106: a label names an enemy that namedWhen opens, and not one it still holds back', () => {
        const cat: Catalogue = { ...pack(), reference: [] };
        const actors = { warden: { name: 'Orrin', namedWhen: { flag: 'keep_reached' } } };
        const problemsWith = (isReached: boolean) => {
            const state = at(cat, s => {
                s.flags = { ...s.flags, keep_reached: isReached };
                s.enemies = [mark('Orrin', true)];
            });
            return liveLabelsHeld(cat, [{ name: 'room', state }], { actors }).problems;
        };
        expect(problemsWith(true)).toEqual([]);
        expect(problemsWith(false)).toEqual([expect.stringContaining('enemy "Orrin"')]);
    });

    it('does not name a label for sharing a word with an item that is not held yet', () => {
        const cat: Catalogue = { ...pack(), items: [{ id: 'potion', label: 'Fire Sword' }] };
        const state = at(cat, s => {
            s.npcs = [mark('Fire Sword Knight')];
        });
        expect(liveLabelsHeld(cat, [{ name: 'hall', state }]).problems).toEqual([]);
    });
});
