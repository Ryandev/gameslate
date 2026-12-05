import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatKeyForGame } from '../appConfig.js';
import type { CompletionResult } from '../completion.js';
import type { ChatDeps } from './useChat.js';
import { useChat } from './useChat.js';
import { renderHook } from '../testing/renderHook.js';

function setup(complete: ChatDeps['complete']) {
    const gameIdRef = { current: 'g' as string | null };
    const deps: ChatDeps = {
        gameId: 'g',
        gameIdRef,
        chatOptions: { hintTier: 2, drawMapTrails: true },
        complete,
        broadcastTrail: vi.fn(),
        chatEnabled: true,
        activePanel: 'chat',
        setActivePanel: vi.fn(),
    };
    return { gameIdRef, deps, hook: renderHook(() => useChat(deps)) };
}

const reply = (cleanText: string): CompletionResult => ({ cleanText, trail: null, actions: [] });

afterEach(() => localStorage.clear());

describe('useChat', () => {
    it('shows the question, streams the answer and saves the finished turn per game', async () => {
        const { hook } = setup(req => {
            req.onPartial?.('Look…');
            return Promise.resolve(reply('Look behind the waterfall.'));
        });
        await act(() => hook.result.current.askCompanion('where now?'));
        expect(hook.result.current.chatTurns.map(t => [t.role, t.content])).toEqual([
            ['user', 'where now?'],
            ['assistant', 'Look behind the waterfall.'],
        ]);
        expect(hook.result.current.streaming).toBe(false);
        expect(JSON.parse(localStorage.getItem(chatKeyForGame('g')) ?? '[]')).toHaveLength(2);
    });

    it("keeps a reply that lands after a game switch out of the new game's chat", async () => {
        let finish: (r: CompletionResult) => void = () => undefined;
        const { hook, gameIdRef } = setup(
            () => new Promise<CompletionResult>(resolve => (finish = resolve)),
        );
        let pending: Promise<void> = Promise.resolve();
        act(() => {
            pending = hook.result.current.askCompanion('where now?');
        });
        gameIdRef.current = 'other';
        await act(async () => {
            finish(reply('Old game answer.'));
            await pending;
        });
        expect(hook.result.current.chatTurns.map(t => t.content)).not.toContain('Old game answer.');
        /* it still belongs to the game it was asked in */
        expect(localStorage.getItem(chatKeyForGame('g'))).toContain('Old game answer.');
    });

    it('shows an error as the answer instead of losing the question', async () => {
        const { hook } = setup(() => Promise.reject(new Error('offline')));
        await act(() => hook.result.current.askCompanion('where now?'));
        expect(hook.result.current.chatTurns.at(-1)?.content).toBe('Error: offline');
    });

    it('a corrupt saved turn is dropped, not the whole conversation', () => {
        localStorage.setItem(
            chatKeyForGame('g'),
            JSON.stringify([
                { role: 'user', content: 'q1' },
                { role: 'assistant', content: 'r1' },
                { role: 'user', content: 42 },
                { role: 'user', content: 'q2' },
                { role: 'assistant', content: 'r2', actions: 'not a list' },
                { role: 'assistant', content: 'r2' },
            ]),
        );
        const { hook } = setup(() => Promise.resolve(reply('')));
        expect(hook.result.current.chatTurns.map(t => t.content)).toEqual(['q1', 'r1', 'q2', 'r2']);
    });

    it('a saved chat that is not a list at all starts empty', () => {
        localStorage.setItem(chatKeyForGame('g'), '{"oops":true}');
        const { hook } = setup(() => Promise.resolve(reply('')));
        expect(hook.result.current.chatTurns).toEqual([]);
    });
});
