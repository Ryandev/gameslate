import { describe, expect, it } from 'vitest';
import { findTablePrice } from './ai-prices.js';
import { AI_KINDS } from './ai-settings.js';
import {
    providerNote,
    startingModel,
    TRIED_MODELS,
    triedFirst,
    triedModelsSchema,
} from './tried-models.js';

const GEMINI_LIST = [
    'gemini-3.0-pro',
    'gemini-3.5-flash-lite',
    'gemini-2.0-old',
    'gemini-3.8-flash',
    'gemini-embedding',
];

describe('the table of models we have tried (SETTINGS-882)', () => {
    it('SETTINGS-882: parses, with a date, what was asked and a line on why for every row', () => {
        expect(() => triedModelsSchema.parse(TRIED_MODELS)).not.toThrow();
        expect(TRIED_MODELS.length).toBeGreaterThan(0);
        for (const row of TRIED_MODELS) {
            expect(row.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            expect(row.asked.length).toBeGreaterThan(10);
            expect(row.why.length).toBeGreaterThan(0);
        }
    });

    it('SETTINGS-882: a row without a date, or with a made-up date, is refused', () => {
        const row = TRIED_MODELS[0];
        expect(triedModelsSchema.safeParse([{ ...row, date: '' }]).success).toBe(false);
        expect(triedModelsSchema.safeParse([{ ...row, date: 'last week' }]).success).toBe(false);
        expect(triedModelsSchema.safeParse([{ ...row, kind: 'nowhere' }]).success).toBe(false);
    });

    it('SETTINGS-882: names only what the Majora test showed: the two Gemini models', () => {
        expect(TRIED_MODELS.map(m => `${m.kind}/${m.model}/${m.verdict}`)).toEqual([
            'gemini/gemini-3.8-flash/good',
            'gemini/gemini-3.5-flash-lite/weaker',
        ]);
    });

    it('SETTINGS-886: a row holds no price of its own', () => {
        for (const m of TRIED_MODELS) {
            expect(Object.keys(m).sort()).toEqual([
                'asked',
                'date',
                'kind',
                'model',
                'verdict',
                'why',
            ]);
        }
    });

    it('SETTINGS-886: every tried model has a price row, so the price beside it stays', () => {
        for (const m of TRIED_MODELS) {
            expect(findTablePrice(m.kind, m.model, '2026-12-29')).not.toBeNull();
        }
    });
});

describe('tried models first (SETTINGS-883)', () => {
    it('SETTINGS-883: the tried ones lead in the table order, the rest follow unchanged', () => {
        const { tried, rest } = triedFirst('gemini', GEMINI_LIST);
        expect(tried.map(m => m.id)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
        expect(tried.map(m => m.why)).toEqual(['Solves puzzles', 'Cheaper, misses more']);
        expect(rest).toEqual(['gemini-3.0-pro', 'gemini-2.0-old', 'gemini-embedding']);
    });

    it('SETTINGS-883: a tried name the provider no longer lists is never shown', () => {
        const { tried, rest } = triedFirst('gemini', ['gemini-3.8-flash', 'other']);
        expect(tried.map(m => m.id)).toEqual(['gemini-3.8-flash']);
        expect([...tried.map(m => m.id), ...rest]).not.toContain('gemini-3.5-flash-lite');
        expect(triedFirst('gemini', ['other']).tried).toEqual([]);
        expect(triedFirst('gemini', ['other']).rest).toEqual(['other']);
    });

    it("SETTINGS-883: the id is the provider's own, for a dated form of a tried model", () => {
        const { tried, rest } = triedFirst('gemini', ['gemini-3.8-flash-latest', 'x']);
        expect(tried.map(m => m.id)).toEqual(['gemini-3.8-flash-latest']);
        expect(rest).toEqual(['x']);
    });

    it('SETTINGS-883: a dated form matches, a near name does not', () => {
        const list = ['gemini-3.8-flash-lite', 'gemini-3.8-flash-8b', 'gemini-3.8-flash-20261201'];
        const { tried, rest } = triedFirst('gemini', list);
        expect(tried.map(m => m.id)).toEqual(['gemini-3.8-flash-20261201']);
        expect(rest).toEqual(['gemini-3.8-flash-lite', 'gemini-3.8-flash-8b']);
    });

    it("SETTINGS-883: another type's tried models are not offered", () => {
        expect(triedFirst('openai', GEMINI_LIST)).toEqual({ tried: [], rest: GEMINI_LIST });
    });
});

describe('the model a device starts on (SETTINGS-884)', () => {
    it('SETTINGS-884: starts on the tried one that did well when nothing is chosen', () => {
        expect(startingModel('gemini', GEMINI_LIST, '')).toBe('gemini-3.8-flash');
        expect(startingModel('gemini', GEMINI_LIST, '  ')).toBe('gemini-3.8-flash');
    });

    it("SETTINGS-884: a player's own choice is kept, tried or not", () => {
        expect(startingModel('gemini', GEMINI_LIST, 'gemini-3.0-pro')).toBe('gemini-3.0-pro');
        expect(startingModel('gemini', GEMINI_LIST, 'gemini-3.5-flash-lite')).toBe(
            'gemini-3.5-flash-lite',
        );
        expect(startingModel('gemini', GEMINI_LIST, 'gone-from-list')).toBe('gone-from-list');
    });

    it('SETTINGS-884: no good tried model listed, or none for the type, starts on nothing', () => {
        expect(startingModel('gemini', ['gemini-3.5-flash-lite', 'x'], '')).toBeUndefined();
        expect(startingModel('openai', ['gpt-6-luna'], '')).toBeUndefined();
        expect(startingModel('gemini', [], '')).toBeUndefined();
    });
});

describe('a type we have not tried (SETTINGS-885)', () => {
    it('SETTINGS-885: says so plainly for every type the table lacks', () => {
        const tried = new Set(TRIED_MODELS.map(m => m.kind));
        const untried = AI_KINDS.filter(k => !tried.has(k));
        expect(untried).toContain('anthropic');
        for (const kind of untried) {
            expect(providerNote(kind)).toBe(
                "We haven't tried these. Pick a bigger one for puzzles.",
            );
        }
    });

    it('SETTINGS-885: a type with a tried model has no such line', () => {
        expect(providerNote('gemini')).toBeUndefined();
    });
});
