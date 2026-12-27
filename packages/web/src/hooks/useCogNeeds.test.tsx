import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginsResponse } from '@gameslate/sdk';
import { questionPlugin } from '../testing/buildQuestion.js';
import { render } from '../testing/render.js';
import { useCogNeeds } from './useCogNeeds.js';

/* SETTINGS-204: the cog's number is "waiting on you", which is untrue on a page that may not act
 * (a visitor's phone that is not paired): it shows only where the page may change things, and the
 * plugins are not even read there for it. */

const waiting: PluginsResponse = {
    plugins: [
        questionPlugin({
            installed: {
                url: 'https://example.com/manifest.json',
                updates: true,
                autoUpdate: false,
                previous: null,
                update: {
                    version: '2.0.0',
                    sha256: 'a'.repeat(64),
                    wants: [],
                    automatic: false,
                    waitingForGame: false,
                },
                checkError: null,
                index: null,
            },
        }),
    ],
    job: null,
    hidden: [],
    known: [],
    refused: [],
    installError: null,
    switchesProblem: null,
    foldersError: null,
    blocks: { problem: null, games: [], folders: [] },
    reading: [],
};

describe('SETTINGS-204: the cog counts only where the page may act', () => {
    const asked: string[] = [];
    beforeEach(() => {
        asked.length = 0;
        window.localStorage.clear();
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                asked.push(url);
                return Promise.resolve(new Response(JSON.stringify(waiting)));
            }),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    async function count(mayChange: boolean) {
        const out: { n?: number } = {};
        const Probe = () => {
            out.n = useCogNeeds(true, mayChange);
            return null;
        };
        render(<Probe />);
        await act(() => new Promise(resolve => setTimeout(resolve, 30)));
        return out.n;
    }

    it('counts the waiting update where the page may change things', async () => {
        expect(await count(true)).toBe(1);
    });

    it('shows no number, and reads no plugins for it, where the page may not act', async () => {
        expect(await count(false)).toBe(0);
        expect(asked.filter(u => u === '/api/plugins')).toEqual([]);
    });
});
