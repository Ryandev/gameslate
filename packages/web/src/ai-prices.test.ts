import { describe, expect, it } from 'vitest';
import { findTablePrice, PRICE_SOURCES, PRICE_TABLE, PRICES_READ } from './ai-prices.js';
import { AI_KIND_INFO } from './ai-settings.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long the table may go unread before the check fails and someone refreshes it. */
const MAX_AGE_DAYS = 180;

describe('the price table', () => {
    it('SETTINGS-38: was read from the providers within the last 180 days', () => {
        const ageDays = (Date.now() - new Date(`${PRICES_READ}T00:00:00Z`).getTime()) / DAY_MS;
        expect(
            ageDays,
            `packages/web/src/ai-prices.ts was read on ${PRICES_READ}, over ${MAX_AGE_DAYS} days ago. ` +
                "Open each page listed at its top, copy the current main chat models' input and " +
                'output prices, drop retired models, and set PRICES_READ to today.',
        ).toBeLessThanOrEqual(MAX_AGE_DAYS);
    });

    it("SETTINGS-38: each source is the provider's own pricing page", () => {
        expect(
            Object.fromEntries(
                Object.entries(PRICE_SOURCES).map(([k, u]) => [k, new URL(u).hostname]),
            ),
        ).toEqual({
            anthropic: 'platform.claude.com',
            openai: 'developers.openai.com',
            gemini: 'aistudio.google.com',
        });
    });

    it('SETTINGS-37: only the types whose prices come from the table have rows, one per model', () => {
        for (const row of PRICE_TABLE) {
            expect(AI_KIND_INFO[row.kind].prices).toBe('table');
            expect(row.inputPerMTok).toBeGreaterThan(0);
            expect(row.outputPerMTok).toBeGreaterThanOrEqual(row.inputPerMTok);
        }
        const keys = PRICE_TABLE.map(r => `${r.kind} ${r.model}`);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('SETTINGS-37: the default Anthropic model has a price', () => {
        expect(
            findTablePrice('anthropic', AI_KIND_INFO.anthropic.defaultModel, PRICES_READ),
        ).toEqual({
            inputPerMTok: 2,
            outputPerMTok: 10,
        });
    });

    it("SETTINGS-37: a model not in the table, or another type's, has no price", () => {
        expect(findTablePrice('anthropic', 'claude-sonnet-9', PRICES_READ)).toBeNull();
        expect(findTablePrice('openrouter', 'claude-sonnet-5-5', PRICES_READ)).toBeNull();
        expect(findTablePrice('gemini', 'claude-sonnet-5-5', PRICES_READ)).toBeNull();
    });

    it('SETTINGS-37: a price the page gives only until a date is gone after it', () => {
        expect(findTablePrice('gemini', 'gemini-3.8-flash', '2026-12-31')).not.toBeNull();
        expect(findTablePrice('gemini', 'gemini-3.8-flash', '2027-01-01')).toBeNull();
    });
});
