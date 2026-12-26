import { describe, expect, it } from 'vitest';
import {
    gameToAskAbout,
    levelFor,
    levelFromOldSwitches,
    revealsFor,
    spoilerPrefsFromSaved,
    wasAsked,
    withLevel,
    withoutReveals,
    withReveal,
} from './spoiler-prefs.js';

describe('spoiler settings', () => {
    it('SPOILERS-02: a game starts at "Where to go next" on a new device', () => {
        const prefs = spoilerPrefsFromSaved(null, null, null);
        expect(levelFor(prefs, 'g')).toBe('left');
        expect(wasAsked(prefs, 'g')).toBe(false);
    });

    it.each([
        ['neither saved', {}, {}, 'left'],
        ['"Hide items not found yet" on', { hideNotFound: true }, {}, 'left'],
        ['"Hide missions not reached yet" on', {}, { hideNotReached: true }, 'left'],
        ['one on, one off', { hideNotFound: false }, { hideNotReached: true }, 'left'],
        ['both saved off', { hideNotFound: false }, { hideNotReached: false }, 'all'],
        /* saving any other Items option wrote it off: no choice made */
        ['one saved off, the other never saved', { hideNotFound: false }, {}, 'left'],
        /* the walkthrough's old "Hide chapters still ahead" was one game's, not a switch here */
        ["the walkthrough's old hideAhead", {}, { hideAhead: true, hideNotReached: false }, 'left'],
        ['a saved value of the wrong type', { hideNotFound: 'yes' }, 7, 'left'],
    ] as const)(
        'SPOILERS-04: the old switches with %s start at the nearest level',
        (_, inv, mis, level) => {
            expect(levelFromOldSwitches(inv, mis)).toBe(level);
            expect(levelFor(spoilerPrefsFromSaved(undefined, inv, mis), 'any')).toBe(level);
        },
    );

    it('SPOILERS-04: saved spoiler settings win over the old switches', () => {
        const saved = { startLevel: 'found', games: { g: { level: 'all', reveals: ['item:x'] } } };
        const prefs = spoilerPrefsFromSaved(saved, { hideNotFound: false }, {});
        expect(levelFor(prefs, 'g')).toBe('all');
        expect(levelFor(prefs, 'other')).toBe('found');
    });

    it('SPOILERS-57: a choice saved as the middle level (before the rename) is still that level', () => {
        const saved = { startLevel: 'left', games: { g: { level: 'left', reveals: [] } } };
        const prefs = spoilerPrefsFromSaved(saved, null, null);
        expect(levelFor(prefs, 'g')).toBe('left');
        expect(levelFor(prefs, 'other')).toBe('left');
    });

    it('SPOILERS-01, SPOILERS-03: a level is per game, and choosing one marks the game asked', () => {
        const prefs = withLevel(spoilerPrefsFromSaved(null, null, null), 'g', 'found');
        expect(levelFor(prefs, 'g')).toBe('found');
        expect(levelFor(prefs, 'h')).toBe('left');
        expect(wasAsked(prefs, 'g')).toBe(true);
        expect(wasAsked(prefs, 'h')).toBe(false);
    });

    it('SPOILERS-13, SPOILERS-14: a reveal is kept per game, once, until "Hide revealed again"', () => {
        let prefs = spoilerPrefsFromSaved(null, null, null);
        prefs = withReveal(withReveal(prefs, 'g', 'item:a'), 'g', 'item:a');
        prefs = withReveal(prefs, 'h', 'item:b');
        expect(revealsFor(prefs, 'g')).toEqual(['item:a']);
        expect(levelFor(prefs, 'g')).toBe('left');
        prefs = withoutReveals(prefs, 'g');
        expect(revealsFor(prefs, 'g')).toEqual([]);
        expect(revealsFor(prefs, 'h')).toEqual(['item:b']);
    });
});

describe('SPOILERS-03: the first-open question', () => {
    it('asks once per game, after its pack loads, and not again once answered', () => {
        const fresh = spoilerPrefsFromSaved(null, null, null);
        expect(gameToAskAbout(fresh, 'g', true)).toBe('g');
        expect(gameToAskAbout(fresh, 'g', false)).toBeNull();
        expect(gameToAskAbout(fresh, null, true)).toBeNull();
        const answered = withLevel(fresh, 'g', 'left');
        expect(gameToAskAbout(answered, 'g', true)).toBeNull();
        expect(gameToAskAbout(answered, 'h', true)).toBe('h');
    });
});
