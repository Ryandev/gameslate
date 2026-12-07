import { describe, expect, it, vi } from 'vitest';
import type { CompletionContext } from './completion.js';
import { errorText, offlineHintText, quotaBlockedMessage, runCompletion } from './completion.js';
import { hint, hintGraph, state } from './testing/fixtures.js';

const NOW = 1_000_000;

function ctx(over: Partial<CompletionContext> = {}): CompletionContext {
    return {
        pack: undefined,
        packViews: null,
        manifest: null,
        hintGraph: hintGraph(hint('h1', 'Look behind the waterfall.')),
        gameState: state(),
        events: [],
        diffRanks: undefined,
        objectives: new Map(),
        manualDoneForGame: new Set(),
        customPinsForGame: [],
        chatOptions: { hintTier: 2, drawMapTrails: true },
        llmSettings: { provider: 'anthropic', model: 'm', apiKey: '' },
        serverLlm: { available: false },
        pairingToken: '',
        onQuotaUpdate: vi.fn(),
        categoryShown: () => true,
        ...over,
    };
}

const NO_PACK = { diffRanks: undefined, catalogue: undefined, objectives: new Map() };

describe('offlineHintText', () => {
    it('joins the matching hints at the asked tier', () => {
        const graph = hintGraph(hint('a', 'One.'), hint('b', 'Two.'));
        expect(offlineHintText(graph, state(), 1, NO_PACK)).toBe('One.\n\nTwo.');
        expect(offlineHintText(graph, state(), 2, NO_PACK)).toBe(
            'One. (clearer)\n\nTwo. (clearer)',
        );
    });

    it('is null with no graph, no state or no match', () => {
        expect(offlineHintText(null, state(), 1, NO_PACK)).toBeNull();
        expect(offlineHintText(hintGraph(hint('a', 'x')), null, 1, NO_PACK)).toBeNull();
        expect(offlineHintText(hintGraph(), state(), 1, NO_PACK)).toBeNull();
    });

    /* its objective gates can't be read before the manifest loads, as liveReply holds back */
    it('is null before the manifest loads', () => {
        const graph = hintGraph(hint('a', 'One.'));
        expect(
            offlineHintText(graph, state(), 1, { ...NO_PACK, objectives: undefined }),
        ).toBeNull();
    });
});

describe('quotaBlockedMessage', () => {
    it('explains a blocked quota with usage and the account', () => {
        const msg = quotaBlockedMessage(
            {
                available: true,
                account: 'me',
                quota: {
                    status: 'rate_limited',
                    blockedUntil: NOW + 60_000,
                    utilization5h: 1,
                    utilization7d: 0.42,
                },
            },
            NOW,
        );
        expect(msg).toMatch(
            /^Claude \(me\) has reached its 5-hour usage limit \(5h: 100%, 7d: 42%\)/,
        );
    });

    it('is null once the block has passed or when not rate limited', () => {
        const quota = { status: 'rate_limited' as const, blockedUntil: NOW };
        expect(quotaBlockedMessage({ available: true, quota }, NOW)).toBeNull();
        expect(
            quotaBlockedMessage({ available: true, quota: { status: 'allowed' } }, NOW),
        ).toBeNull();
        expect(quotaBlockedMessage({ available: true }, NOW)).toBeNull();
    });
});

describe('runCompletion without a live AI', () => {
    const req = { prompt: 'where now?', tier: 2 as const, priorTurns: [] };

    it('answers from the offline hints when no AI is configured', async () => {
        const res = await runCompletion(ctx(), req);
        expect(res.cleanText).toContain('Look behind the waterfall. (clearer)');
        expect(res.metaNote).toBe('Offline Field Manual hint');
    });

    it('says so when no hint matches either', async () => {
        const res = await runCompletion(ctx({ hintGraph: hintGraph() }), req);
        expect(res.cleanText).toBe('No gated hint matched your current flags yet.');
    });

    it("doesn't call server Claude while its quota is blocked", async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        const blocked = ctx({
            serverLlm: {
                available: true,
                quota: { status: 'rate_limited', blockedUntil: Date.now() + 60_000 },
            },
        });
        const res = await runCompletion(blocked, req);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(res.metaNote).toBe('Rate limit active · Offline Field Manual hint');
        expect(res.cleanText).toMatch(
            /Look behind the waterfall\. \(clearer\)\n\n—\nServer Claude has reached/,
        );
        fetchSpy.mockRestore();
    });

    it('waits for game state before asking a configured AI', async () => {
        const res = await runCompletion(
            ctx({ llmSettings: { provider: 'anthropic', model: 'm', apiKey: 'k' } }),
            req,
        );
        expect(res).toEqual({
            cleanText: 'Waiting for active game state…',
            trail: null,
            actions: [],
        });
    });
});

describe('errorText', () => {
    it('prefers an error message, else stringifies', () => {
        expect(errorText(new Error('boom'))).toBe('boom');
        expect(errorText({ message: 'shaped' })).toBe('shaped');
        expect(errorText('plain')).toBe('plain');
    });
});
