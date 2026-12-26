import { describe, expect, it } from 'vitest';
import { pin } from '../testing/fixtures.js';
import { actorsFor } from './cardActor.js';

/* MAP-386: a boss's pin carries the notes of the bosses its name holds. */

const notes = {
    queen_gohma: { tip: 'Hit her eye.', picture: 'gohma' },
    slogra: { tip: 'Shoot the spear.' },
    gaibon: { tip: 'Duck the fireballs.' },
    death: { tip: 'Not Deathstroke.' },
    skulltula: { tip: 'Hit the back.' },
    ganons_shadow: { tip: 'Light arrows.' },
    pok_mon: { tip: 'Accented.' },
    gohma: { tip: 'The short name.' },
};
const p = {
    actorNotes: notes,
    gameId: 'g',
    localActors: new Set(['gohma']),
    localImageExt: 'webp' as const,
    localAssetsRev: undefined,
};
const keys = (label: string, category: string | undefined, hidden = false) =>
    actorsFor(pin('x', { label, category }), p, hidden).map(a => a.key);

describe('actorsFor (MAP-386)', () => {
    it('MAP-386: a boss pin gets its boss’s note, with the picture', () => {
        const [gohma] = actorsFor(pin('x', { label: 'Queen Gohma', category: 'bosses' }), p, false);
        expect(gohma?.key).toBe('queen_gohma');
        expect(gohma?.facts.tip).toBe('Hit her eye.');
        expect(gohma?.picture).toBe('/local-assets/g/actors/gohma.webp');
    });
    it('MAP-386: one pin of two bosses carries both notes', () => {
        expect(keys('Slogra and Gaibon', 'bosses')).toEqual(['slogra', 'gaibon']);
    });
    it('MAP-386: whole words only, and only for the bosses category', () => {
        expect(keys('Deathstroke', 'bosses')).toEqual([]);
        expect(keys('Death', 'bosses')).toEqual(['death']);
        expect(keys('Skulltula', 'chests')).toEqual([]);
    });
    it('MAP-386: a pin the level holds back carries none, so no name leaks', () => {
        expect(keys('Queen Gohma', 'bosses', true)).toEqual([]);
    });
    it('MAP-386: a name is matched as the note keys are made: an apostrophe or an accent does not break it', () => {
        expect(keys('Ganon’s Shadow', 'bosses')).toEqual(['ganons_shadow']);
        expect(keys("Ganon's Shadow", 'bosses')).toEqual(['ganons_shadow']);
        expect(keys('Pokémon', 'bosses')).toEqual(['pok_mon']);
    });
    it('MAP-386: where one note’s words are within another matched note’s, only the longer shows', () => {
        expect(keys('Queen Gohma', 'bosses')).toEqual(['queen_gohma']);
        expect(keys('Gohma', 'bosses')).toEqual(['gohma']);
    });
    it('a live enemy’s pin keeps its one note, as before', () => {
        expect(
            actorsFor({ ...pin('e', { label: 'Skulltula' }), kind: 'enemy' }, p, false).map(
                a => a.key,
            ),
        ).toEqual(['skulltula']);
    });
});

describe('actorsFor, a live enemy naming its own entry (MAP-457)', () => {
    const two = { ...p, actorNotes: { axe_knight: { tip: 'a' }, axe_knight_2: { tip: 'b' } } };
    const keysOf = (notes: string | undefined) =>
        actorsFor(pin('e1', { label: 'Axe Knight', kind: 'enemy', notes }), two, false).map(
            a => a.key,
        );
    it('MAP-457: the entry it names is drawn, not its name’s', () => {
        expect(keysOf('axe_knight_2')).toEqual(['axe_knight_2']);
    });
    it('MAP-457: naming none, or a key the file lacks, falls back to its name', () => {
        expect(keysOf(undefined)).toEqual(['axe_knight']);
        expect(keysOf('no_such_key')).toEqual(['axe_knight']);
    });
});
