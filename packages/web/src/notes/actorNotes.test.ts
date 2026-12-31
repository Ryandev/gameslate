import { actorNotesKey } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { pin } from '../testing/fixtures.js';
import { findActorFacts } from './actorNotes.js';

/* MAP-457: an actor's entry in the actor notes: the one it names, else its label's. */

const notes = { axe_knight: { tip: 'a' }, axe_knight_2: { tip: 'b' } };
const actor = (over: Parameters<typeof pin>[1]) => pin('e1', { label: 'Axe Knight', ...over });

describe('findActorFacts and actorNotesKey', () => {
    it('MAP-457: the entry named wins, and the key comes back with its facts', () => {
        expect(findActorFacts(notes, actor({ kind: 'enemy', notes: 'axe_knight_2' }))).toEqual({
            key: 'axe_knight_2',
            facts: { tip: 'b' },
        });
        expect(findActorFacts(notes, actor({ kind: 'enemy' }))?.key).toBe('axe_knight');
    });

    it('MAP-457: a key the file lacks falls back to the name; __proto__ is no key', () => {
        for (const named of ['no_such_key', '__proto__', 'constructor', 'toString'])
            expect(actorNotesKey(notes, actor({ kind: 'enemy', notes: named })), named).toBe(
                'axe_knight',
            );
        expect(actorNotesKey(notes, { label: 'Nobody', notes: 'toString' })).toBeUndefined();
    });

    it('MAP-632: one the game calls "?" has no facts, though it names its entry', () => {
        const unknown = actor({ kind: 'enemy', label: '?', notes: 'axe_knight_2' });
        expect(findActorFacts(notes, unknown)).toBeUndefined();
    });

    it('MAP-457: a notes on a kind that is not an enemy or NPC is ignored', () => {
        expect(
            findActorFacts(notes, actor({ kind: 'poi', notes: 'axe_knight_2' })),
        ).toBeUndefined();
        expect(
            findActorFacts(notes, actor({ kind: 'exit', notes: 'axe_knight_2' })),
        ).toBeUndefined();
        expect(findActorFacts(notes, actor({ kind: 'npc', notes: 'axe_knight_2' }))?.key).toBe(
            'axe_knight_2',
        );
    });
});
