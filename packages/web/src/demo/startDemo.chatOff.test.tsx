import { act } from 'react';
import type * as ReactDomClient from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ServerWsMessageSchema } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatOff } from '../chat/chatOff.js';
import type { DemoData } from './demoData.js';
import { startDemo } from './startDemo.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/* every root the page mounts: startDemo keeps none (the page lives as long as the tab), so the
 * test unmounts them itself, else a render scheduled by a late load-step change runs after the
 * test's environment is gone ("window is not defined", #205) */
const mounted: Root[] = [];
vi.mock('react-dom/client', async importOriginal => {
    const actual = await importOriginal<typeof ReactDomClient>();
    return {
        ...actual,
        createRoot: (...args: Parameters<typeof actual.createRoot>) => {
            const root = actual.createRoot(...args);
            mounted.push(root);
            return root;
        },
    };
});

/* the page's own wiring of DEMO-06: whatever app it mounts reads the reason the chat is off */
vi.mock('../App.js', () => ({
    App: () => <p data-testid="chat-off-reason">{useChatOff() ?? 'chat is on'}</p>,
}));
vi.mock('./EnginePane.js', () => ({ EnginePane: () => null }));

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
const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
});
const data: DemoData = {
    gameId: 'doom',
    pluginId: 'p',
    inputs: [],
    routes: {
        '/api/plugins': json({
            plugins: [],
            job: null,
            hidden: [],
            known: [],
            refused: [],
            installError: null,
            switchesProblem: null,
            foldersError: null,
            blocks: { problem: null, games: [], folders: [] },
            reading: [],
        }),
        '/api/maps-built/doom': json({
            plugin: { pluginId: 'p', name: 'P', version: '1.0.0' },
            maps: { state: 'none' },
        }),
    },
    messages: [hello],
    sizes: { 'q.wasm': 1 },
};
const realFetchBefore = window.fetch.bind(window);

beforeEach(() => {
    document.body.innerHTML =
        '<div id="demo-top"></div><div id="engine-pane"></div><div id="app"></div><div id="demo-foot"></div>';
});
afterEach(async () => {
    /* let the page's map build, which startDemo does not wait for, finish its updates first */
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await act(async () => {
        for (const root of mounted.splice(0)) root.unmount();
        await Promise.resolve();
    });
    window.fetch = realFetchBefore;
    document.body.innerHTML = '';
});

describe('the demo page and the AI chat', () => {
    it('DEMO-06: the app the page mounts is told the chat is off, and why', async () => {
        const realFetch = vi.fn((url: RequestInfo | URL) =>
            Promise.resolve(new Response(url === 'q.wasm' ? 'q' : JSON.stringify(data))),
        );
        await act(async () => {
            await startDemo({
                realFetch,
                quickJsPath: 'q.wasm',
                openMapBuilder: () =>
                    Promise.resolve({
                        level: () => Promise.resolve({ matched: 0, built: 0, failed: [] }),
                        close: () => undefined,
                    }),
            });
        });
        const reason = document.querySelector('[data-testid=chat-off-reason]')?.textContent;
        expect(reason).toContain('The AI chat is off in the demo');
    });
});
