import type { ActorFacts, GameState, SpoilerLevel } from '@mabelguide/sdk';
import { SpoilerLevelSchema } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { scopeAt } from '../testing/spoilers.js';
import { droppedByLine } from './droppedBy.js';

const state = (flags: Record<string, boolean>): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'keep',
    position: null,
    inventory: [],
    objectives: {},
    flags,
    counters: {},
});
const drops = (itemId: string): Pick<ActorFacts, 'drops'> => ({ drops: [{ item: 'x', itemId }] });
const NOTES: Record<string, ActorFacts> = {
    zombie: { name: 'Zombie', seenWhen: { flag: 'zombie' }, ...drops('ring') },
    bat: { name: 'Bat', seenWhen: { flag: 'bat' }, ...drops('ring') },
    /* the same name under another key: named once */
    bat2: { name: 'Bat', seenWhen: { flag: 'bat2' }, ...drops('ring') },
    ghost: { name: 'Ghost', seenWhen: { flag: 'ghost' }, drops: [{ item: 'Ring, rarely' }] },
    /* no record of meeting it: only at level 3 */
    claw: { name: 'Claw', ...drops('ring') },
    /* no name: never listed */
    unnamed: drops('ring'),
    other: { name: 'Other', seenWhen: { flag: 'other' }, ...drops('sword') },
};
const LEVELS = SpoilerLevelSchema.options;
const line = (
    level: SpoilerLevel,
    flags: Record<string, boolean> | null,
    over: Partial<Parameters<typeof droppedByLine>[0]> = {},
) =>
    droppedByLine({
        itemId: 'ring',
        sentence: 'Some enemies',
        notes: NOTES,
        problem: null,
        scope: scopeAt(level, flags ? { state: state(flags) } : {}),
        state: flags ? state(flags) : null,
        ...over,
    });
const allMet = { zombie: true, bat: true, bat2: true, ghost: true, other: true };
const namesOf = (d: ReturnType<typeof line>) =>
    d?.kind === 'names' ? d.names.map(n => n.name) : d;

describe('ITEMS-93: the "Dropped by" line, at every spoiler level', () => {
    it('ITEMS-93: at Everything names every named actor whose drops hold the item, in the file order, each name once, with no record needed', () => {
        expect(namesOf(line('all', null))).toEqual(['Zombie', 'Bat', 'Claw']);
    });

    it.each(LEVELS.filter(l => l !== 'all'))(
        'QUEST-10: at level %s an actor whose record is not read (its flag absent from the state) is not named',
        level => {
            expect(namesOf(line(level, { zombie: true }))).toEqual(['Zombie']);
        },
    );

    it.each(LEVELS.filter(l => l !== 'all'))(
        'ITEMS-93: at level %s only an actor the game says was met is named, the unmet neither named nor counted',
        level => {
            expect(namesOf(line(level, { zombie: true, bat: false, claw: true }))).toEqual([
                'Zombie',
            ]);
            const d = line(level, { zombie: true, bat: true, bat2: true });
            expect(namesOf(d)).toEqual(['Zombie', 'Bat']);
            expect(d).toMatchObject({ more: 0 });
        },
    );

    it.each(LEVELS.filter(l => l !== 'all'))(
        'QUEST-106: at level %s an actor that namedWhen opens is named, and one it holds back is not',
        level => {
            const notes: Record<string, ActorFacts> = {
                crab: { name: 'Crab', namedWhen: { flag: 'beach' }, ...drops('ring') },
                wolf: { name: 'Wolf', namedWhen: { flag: 'forest' }, ...drops('ring') },
            };
            expect(namesOf(line(level, { beach: true, forest: false }, { notes }))).toEqual([
                'Crab',
            ]);
        },
    );

    it.each(LEVELS.filter(l => l !== 'all'))(
        'ITEMS-93: at level %s with none met, before the state arrives, or with no record the sentence is the line',
        level => {
            const sentence = { kind: 'sentence', text: 'Some enemies' };
            expect(line(level, { zombie: false })).toEqual(sentence);
            expect(line(level, null)).toEqual(sentence);
            /* an actor the game keeps no record of is never named below Everything */
            expect(line(level, { claw: true })).toEqual(sentence);
            expect(line(level, { zombie: false }, { sentence: undefined })).toBeNull();
        },
    );

    it('ITEMS-93: at most four names, then "+N more" counting only those that may be named', () => {
        const many: Record<string, ActorFacts> = Object.fromEntries(
            ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(k => [
                k,
                { name: k.toUpperCase(), seenWhen: { flag: k }, ...drops('ring') },
            ]),
        );
        const flags = { a: true, b: true, c: true, d: true, e: true, f: true, g: false };
        const d = line('left', flags, { notes: many });
        expect(d).toMatchObject({ kind: 'names', more: 2 });
        expect(namesOf(d)).toEqual(['A', 'B', 'C', 'D']);
        expect(line('all', flags, { notes: many })).toMatchObject({ more: 3 });
    });

    it('ITEMS-95: a file that is not built or cannot be read is the sentence, never "nothing drops it"', () => {
        expect(line('all', allMet, { notes: null })).toEqual({
            kind: 'sentence',
            text: 'Some enemies',
        });
        expect(line('all', allMet, { problem: 'unreadable' })).toEqual({
            kind: 'sentence',
            text: 'Some enemies',
        });
        expect(line('all', allMet, { notes: null, sentence: undefined })).toBeNull();
    });

    it('ITEMS-93: an item no note names, and an entry with no item, fall back to the sentence', () => {
        expect(line('all', allMet, { itemId: 'nothing' })).toEqual({
            kind: 'sentence',
            text: 'Some enemies',
        });
        expect(line('all', allMet, { itemId: undefined })).toEqual({
            kind: 'sentence',
            text: 'Some enemies',
        });
    });
});
