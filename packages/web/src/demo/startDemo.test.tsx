import { act } from 'react';
import { ServerWsMessageSchema } from '@gameslate/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoData } from './demoData.js';
import { gameToAskAbout, SPOILERS_KEY, SpoilerPrefsSchema } from '../spoilers/spoiler-prefs.js';
import { RELEASES_URL } from './DemoIntro.js';
import { loadSteps } from './loadSteps.js';
import { startDemo } from './startDemo.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const hello = ServerWsMessageSchema.parse({
    type: 'hello',
    protocolVersion: 1,
    sessionId: 's1',
    seq: 1,
    hostname: 'demo',
    activeGameId: 'doom',
    stateSchemaVersion: 1,
    unsupportedBuild: null,
    lastSession: null,
});
const data: DemoData = {
    gameId: 'doom',
    pluginId: 'p',
    inputs: [],
    routes: {},
    messages: [hello],
};

const realFetchBefore = window.fetch.bind(window);
let realFetch: ReturnType<typeof vi.fn>;
let dataStatus = 200;

beforeEach(() => {
    dataStatus = 200;
    loadSteps.reset();
    document.body.innerHTML =
        '<div id="demo-top"></div><div id="engine-pane"></div><div id="app"></div><div id="demo-foot"></div>';
    realFetch = vi.fn((url: string) =>
        Promise.resolve(
            url === 'demo-data.json'
                ? new Response(JSON.stringify(data), { status: dataStatus })
                : new Response('', { status: 404 }),
        ),
    );
});
afterEach(() => {
    window.fetch = realFetchBefore;
    document.body.innerHTML = '';
});

describe('starting the demo page', () => {
    it("DEMO-27: the app's first-open spoiler question is answered for the demo's game before the app starts", async () => {
        window.localStorage.clear();
        await act(async () => {
            await startDemo({
                realFetch: realFetch as unknown as typeof fetch,
                buildLocalMap: () => Promise.resolve({}),
            });
        });
        const saved: unknown = JSON.parse(window.localStorage.getItem(SPOILERS_KEY) ?? 'null');
        const prefs = SpoilerPrefsSchema.parse(saved);
        expect(gameToAskAbout(prefs, data.gameId, true)).toBeNull();
        expect(prefs.games[data.gameId]?.level).toBe('all');
        expect(document.querySelector('[role=dialog]')).toBeNull();
    });

    it('DEMO-13: the page mounts its header, the game in its own section, and the footer with the release link and the notices', async () => {
        await act(async () => {
            await startDemo({
                realFetch: realFetch as unknown as typeof fetch,
                buildLocalMap: () => Promise.resolve({}),
            });
        });
        /* the header's title, then the game's section with its own heading (#86: no "Play the
         * game" link: the game stands beside the app, in the first screen) */
        expect(document.querySelector('#demo-top h1')?.textContent).toBe(
            'Play the game, watch the app follow it',
        );
        expect(document.querySelector('#engine-pane section h2')?.textContent).toBe('The game');
        const hrefs = [...document.querySelectorAll('#demo-foot a')].map(a =>
            a.getAttribute('href'),
        );
        expect(hrefs).toContain('https://github.com/Ryandev/gameslate/releases/latest');
        expect(hrefs).toContain('licences/COPYING-freedoom.txt');
    });

    it("DEMO-21: a map that could not be built is shown in the app's place, and what the page drew is not overwritten", async () => {
        const logs: unknown[] = [];
        await act(async () => {
            await startDemo({
                realFetch: realFetch as unknown as typeof fetch,
                buildLocalMap: () => Promise.reject(new Error('the map took too long')),
            }).catch(e => logs.push(e));
        });
        expect(logs).toEqual([]);
        const app = document.getElementById('app')?.textContent ?? '';
        expect(app).toContain('could not be built');
        expect(app).toContain('the map took too long');
        expect(app).not.toContain('The demo could not start');
        expect(loadSteps.get().map).toBe('failed');
    });

    it('DEMO-21: while the map builds the page says so, before the app', async () => {
        let finish: (routes: Record<string, never>) => void = () => undefined;
        const building = new Promise<Record<string, never>>(resolve => {
            finish = resolve;
        });
        const started = startDemo({
            realFetch: realFetch as unknown as typeof fetch,
            buildLocalMap: () => building,
        });
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(document.getElementById('app')?.textContent).toContain('Building the map');
        /* DEMO-29: busy and out of reach while it builds */
        expect(document.querySelector('#app [aria-busy=true] [inert]')).not.toBeNull();
        await act(async () => {
            finish({});
            await started;
        });
        expect(document.getElementById('app')?.textContent).not.toContain('Building the map');
        /* DEMO-29: done, the outline, the bar and the warning are gone */
        expect(document.querySelector('#app [inert]')).toBeNull();
        expect(document.querySelector('#app [role=progressbar]')).toBeNull();
    });

    it('DEMO-03: a recording that cannot be read is thrown, for the page to say so', async () => {
        dataStatus = 500;
        await expect(
            startDemo({
                realFetch: realFetch as unknown as typeof fetch,
                buildLocalMap: () => Promise.resolve({}),
            }),
        ).rejects.toThrow(/demo-data.json: HTTP 500/);
    });

    it('DEMO-23: the app is given the live line when the build has one, and the recording when it has none', async () => {
        const seen: string[] = [];
        const factory = () => {
            seen.push('live');
            return {
                readyState: 0,
                send: () => undefined,
                close: () => undefined,
                onopen: null,
                onclose: null,
                onmessage: null,
            };
        };
        await act(async () => {
            await startDemo({
                realFetch: realFetch as unknown as typeof fetch,
                buildLocalMap: () => Promise.resolve({}),
                liveTransport: () => Promise.resolve(factory),
            });
        });
        expect(factory).toBeDefined();
        const withLive = document.getElementById('app')?.textContent ?? '';
        expect(seen.length).toBeGreaterThan(0);
        expect(withLive).not.toContain('could not');
        /* DEMO-32: the map is through, and the live step waits for the app's first reading */
        expect(loadSteps.get()).toMatchObject({ map: 'done', live: 'working' });
    });

    it('DEMO-23: a live line that says null leaves the recording in place', async () => {
        let asked = 0;
        await act(async () => {
            await startDemo({
                realFetch: realFetch as unknown as typeof fetch,
                buildLocalMap: () => Promise.resolve({}),
                liveTransport: () => {
                    asked += 1;
                    return Promise.resolve(null);
                },
            });
        });
        expect(asked).toBe(1);
        expect(document.getElementById('app')?.textContent ?? '').not.toContain('could not');
        /* DEMO-32: the recording needs no connecting */
        expect(loadSteps.get()).toMatchObject({ map: 'done', live: 'skipped' });
    });

    it('DEMO-10, DEMO-24: the footer is mounted, with the notices and the latest release', async () => {
        await act(async () => {
            await startDemo({
                realFetch: realFetch as unknown as typeof fetch,
                buildLocalMap: () => Promise.resolve({}),
            });
        });
        const hrefs = [...document.querySelectorAll('#demo-foot a')].map(a =>
            a.getAttribute('href'),
        );
        expect(hrefs).toContain(RELEASES_URL);
        expect(hrefs).toContain('licences/SOURCE-OFFER.txt');
    });
});
