import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginsResponse } from '@mabelguide/sdk';
import { questionPlugin } from '../testing/buildQuestion.js';
import { SettingsHome } from '../panels/SettingsHome.js';
import { consentState, prompt } from '../testing/consent.js';
import { render } from '../testing/render.js';
import { pairingApi } from '../testing/pairing.js';
import type { ConsentState } from '../session/consent-messages.js';
import { useNeedsYou } from './useNeedsYou.js';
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
                update: {
                    version: '2.0.0',
                    sha256: 'a'.repeat(64),
                    wants: [],
                    automatic: false,
                    shown: 'c'.repeat(64),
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

    async function count(mayChange: boolean, consent: ConsentState | null = null) {
        const out: { n?: number } = {};
        const Probe = () => {
            out.n = useCogNeeds(true, mayChange, consent).count;
            return null;
        };
        render(<Probe />);
        await act(() => new Promise(resolve => setTimeout(resolve, 30)));
        return out.n;
    }

    it('counts the waiting update where the page may change things', async () => {
        expect(await count(true)).toBe(1);
    });

    it('SETTINGS-347: counts what the page lists, a read question too', async () => {
        const consent = consentState({ prompts: [prompt({ promptId: 'q1' })] });
        expect(await count(true, consent)).toBe(2);
        expect(await count(false, consent)).toBe(0);
    });

    it('shows no number, and reads no updates for it, where the page may not act', async () => {
        expect(await count(false)).toBe(0);
        expect(asked.filter(u => u === '/api/updates')).toEqual([]);
    });

    it('NOTICE-10: that page still reads the plugins, for the bar, and is told the job', async () => {
        const out: { busy?: unknown; n?: number } = {};
        const Probe = () => {
            const cog = useCogNeeds(true, false, null);
            out.busy = cog.busy;
            out.n = cog.count;
            return null;
        };
        render(<Probe />);
        await act(() => new Promise(resolve => setTimeout(resolve, 30)));
        expect(asked).toContain('/api/plugins');
        expect(out.n).toBe(0);
    });
});

/* the cog's reader and the list on one screen, each with its own hook, as the app has them */
function CogAndList() {
    const inputs = { plugins: waiting, consent: null, updates: null };
    const count = useNeedsYou(inputs).count;
    const needs = useNeedsYou(inputs);
    return (
        <>
            <output data-cog>{count}</output>
            <SettingsHome
                rows={new Map()}
                now={{
                    card: { playing: false, title: 'No game running', hint: null, action: null },
                    devices: 0,
                }}
                needs={needs}
                pairing={pairingApi()}
                onGo={() => undefined}
            />
        </>
    );
}

describe('the number on the cog follows the list', () => {
    beforeEach(() => window.localStorage.clear());
    const cog = (r: ReturnType<typeof render>) =>
        r.container.querySelector('[data-cog]')?.textContent;

    it('SETTINGS-202: dismissing on the list lowers the cog at once', () => {
        const r = render(<CogAndList />);
        expect(cog(r)).toBe('1');
        r.click(r.container.querySelector<HTMLElement>('.settings-need-dismiss') ?? undefined);
        expect(cog(r)).toBe('0');
        expect(r.container.querySelectorAll('.settings-need')).toHaveLength(0);
    });

    it('SETTINGS-203: a dismissed item stays out after a reload', () => {
        const first = render(<CogAndList />);
        first.click(
            first.container.querySelector<HTMLElement>('.settings-need-dismiss') ?? undefined,
        );
        first.unmount();
        expect(cog(render(<CogAndList />))).toBe('0');
    });
});
