import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCheckNotes, NOTES_UNREADABLE, useCheckNotes } from './notes/checkNotes.js';
import { renderHook } from './testing/renderHook.js';

const settle = () => act(async () => new Promise(r => setTimeout(r, 0)));
const notes = { temple: { chest_4: { name: 'Map Chest' } } };

function stubFetch(answer: (url: string) => Response | Error) {
    vi.stubGlobal('fetch', (url: string) => {
        const a = answer(url);
        return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    });
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('fetchCheckNotes', () => {
    it.each<[string, Response | Error]>([
        ['a 404 (not built yet)', new Response('', { status: 404 })],
        ['no answer from the PC', new TypeError('offline')],
    ])('%s: no notes, and nothing to tell the player', async (_what, answer) => {
        stubFetch(() => answer);
        expect(await fetchCheckNotes('g', 'n.json')).toEqual({ notes: null, problem: null });
    });

    /* Regression: any failed fetch or unparseable body read as "not built yet", silently */
    it.each<[string, Response]>([
        ['a server error', new Response('boom', { status: 500 })],
        ['a body that is not JSON', new Response('{"locat', { status: 200 })],
    ])('%s: the player hears the notes are unreadable', async (_what, answer) => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        stubFetch(() => answer);
        expect(await fetchCheckNotes('g', 'n.json')).toEqual({
            notes: null,
            problem: NOTES_UNREADABLE,
        });
    });

    it('reads a built file', async () => {
        stubFetch(() => new Response(JSON.stringify({ locations: notes })));
        expect(await fetchCheckNotes('g', 'n.json')).toEqual({ notes, problem: null });
    });
});

describe('useCheckNotes', () => {
    /* Regression: after a game switch, the last game's notes problem showed for a render */
    it("never shows another game's load, even before the new one's arrives", async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        stubFetch(url =>
            url.includes('/a/')
                ? new Response('boom', { status: 500 })
                : new Response(JSON.stringify({ locations: notes })),
        );
        let gameId = 'a';
        const hook = renderHook(() => useCheckNotes(gameId, 'n.json', 0));
        await settle();
        expect(hook.result.current.problem).toBe(NOTES_UNREADABLE);
        gameId = 'b';
        hook.rerender();
        expect(hook.result.current).toEqual({ notes: null, problem: null });
        await settle();
        expect(hook.result.current).toEqual({ notes, problem: null });
        hook.unmount();
    });
});
