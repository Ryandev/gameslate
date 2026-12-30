import { describe, expect, it } from 'vitest';
import { findTablePrice, PRICE_SOURCES, PRICE_TABLE, PRICES_READ, rowCovers } from './ai-prices.js';
import { dayKey } from './llm-usage.js';
import { AI_KIND_INFO } from './ai-settings.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long the table may go unread before the check fails and someone refreshes it. */
const MAX_AGE_DAYS = 180;

describe('the price table', () => {
    it('SETTINGS-38: was read from the providers within the last 180 days', () => {
        const ageDays = (Date.now() - new Date(`${PRICES_READ}T00:00:00Z`).getTime()) / DAY_MS;
        expect(
            ageDays,
            `packages/web/src/ai/ai-prices.ts was read on ${PRICES_READ}, over ${MAX_AGE_DAYS} days ago. ` +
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
        const keys = PRICE_TABLE.map(r => `${r.kind} ${r.model} ${r.from ?? ''}`);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it("SETTINGS-38: a price that ends has its successor, so no model's price lapses", () => {
        const today = dayKey(new Date());
        const lapsed = PRICE_TABLE.filter(
            r =>
                r.until !== undefined &&
                r.until < today &&
                !PRICE_TABLE.some(
                    n => n.kind === r.kind && n.model === r.model && rowCovers(n, today),
                ),
        ).map(r => `${r.kind} ${r.model} (until ${r.until})`);
        expect(
            lapsed,
            'packages/web/src/ai/ai-prices.ts: these prices have ended with no row after them. Read ' +
                "the provider's pricing page and add the current price as a row `from` the next day.",
        ).toEqual([]);
        /* and no two rows for one model cover the same day: the lookup would pick by order */
        for (const r of PRICE_TABLE) {
            for (const day of [r.from, r.until].filter(d => d !== undefined)) {
                const covering = PRICE_TABLE.filter(
                    n => n.kind === r.kind && n.model === r.model && rowCovers(n, day),
                );
                expect(covering, `${r.model} on ${day}`).toHaveLength(1);
            }
        }
        /* and each ending row is followed the next day, with no gap */
        for (const r of PRICE_TABLE.filter(row => row.until !== undefined)) {
            const next = new Date(`${r.until}T12:00:00`);
            next.setDate(next.getDate() + 1);
            const successor = PRICE_TABLE.find(
                n => n.kind === r.kind && n.model === r.model && n.from === dayKey(next),
            );
            expect(successor, `${r.model} after ${r.until}`).toBeDefined();
        }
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
        expect(findTablePrice('anthropic', 'claude-opus-5-6', PRICES_READ)).toEqual({
            inputPerMTok: 4,
            outputPerMTok: 20,
        });
        expect(findTablePrice('anthropic', 'claude-sonnet-5-6', PRICES_READ)).toEqual({
            inputPerMTok: 2,
            outputPerMTok: 10,
        });
        expect(findTablePrice('anthropic', 'claude-sonnet-9', PRICES_READ)).toBeNull();
        expect(findTablePrice('openrouter', 'claude-sonnet-5-5', PRICES_READ)).toBeNull();
        expect(findTablePrice('gemini', 'claude-sonnet-5-5', PRICES_READ)).toBeNull();
    });

    it('SETTINGS-37: a price that changes on a date is the one covering the day', () => {
        expect(findTablePrice('gemini', 'gemini-3.8-flash', '2026-12-31')).toEqual({
            inputPerMTok: 0.75,
            outputPerMTok: 3.75,
        });
        expect(findTablePrice('gemini', 'gemini-3.8-flash', '2027-01-01')).toEqual({
            inputPerMTok: 1.5,
            outputPerMTok: 7.5,
        });
    });
});
