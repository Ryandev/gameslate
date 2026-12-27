import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlugins } from '../hooks/usePlugins.js';
import { installedInfo, pluginsData, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { PluginsPage } from './PluginsPage.js';

/* The Plugins pages over the real `usePlugins` hook and a faked network: what a press sends, to
 * which route and with what body, is what the old card sent (SETTINGS-316, 317). The other tests
 * of the pages fake the whole api and so can't see a route change. */

interface Sent {
    url: string;
    body: unknown;
}

let sent: Sent[];
let listed: ReturnType<typeof pluginView>[];

beforeEach(() => {
    sent = [];
    listed = [pluginView({ installed: installedInfo({ previous: '0.0.9', autoUpdate: true }) })];
    window.location.hash = '#settings/plugins/idtech1';
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            if (init?.method === 'POST' && typeof init.body === 'string') {
                sent.push({ url, body: JSON.parse(init.body) });
                return Promise.resolve(new Response('{}'));
            }
            return Promise.resolve(new Response(JSON.stringify(pluginsData({ plugins: listed }))));
        }),
    );
});
afterEach(() => {
    vi.unstubAllGlobals();
    window.location.hash = '';
});

function Page() {
    const api = usePlugins(true, true);
    return <PluginsPage api={api} mayChange gameId={null} />;
}

const settled = () => act(async () => void (await new Promise(done => setTimeout(done, 0))));
const posts = () => sent.filter(s => s.url !== '/api/plugins/check');

async function open() {
    const r = render(<Page />);
    await settled();
    return r;
}

describe('SETTINGS-316: the page sends what the card sent, to the same routes', () => {
    it('a switch posts to /api/plugins/feature with the plugin, the feature and the new state', async () => {
        const r = await open();
        r.click(r.button(/Read the live game/));
        await settled();
        expect(posts()).toEqual([
            {
                url: '/api/plugins/feature',
                body: { pluginId: 'idtech1', feature: 'live', on: false },
            },
        ]);
    });

    it('Update automatically and Go back post to their own routes', async () => {
        const r = await open();
        r.click(r.button(/Update automatically/));
        await settled();
        r.click(r.button('Go back to 0.0.9'));
        await settled();
        expect(posts()).toEqual([
            { url: '/api/plugins/auto-update', body: { pluginId: 'idtech1', on: false } },
            { url: '/api/plugins/rollback', body: { pluginId: 'idtech1' } },
        ]);
    });

    it('Hide on a built-in plugin posts to /api/plugins/hide', async () => {
        listed = [pluginView({ installed: null })];
        const r = await open();
        r.click(r.button('Hide (built in)'));
        await settled();
        expect(posts()).toEqual([
            { url: '/api/plugins/hide', body: { pluginId: 'idtech1', hidden: true } },
        ]);
    });
});

describe('SETTINGS-317, 325: Remove plugin posts to /api/plugins/remove and follows the PC', () => {
    const confirm = (r: ReturnType<typeof render>) =>
        r.click(
            r.container.querySelector<HTMLButtonElement>('.settings-popup .settings-btn-danger') ??
                undefined,
        );

    it('sends the plugin to remove, and returns to the list once the PC no longer lists it', async () => {
        const r = await open();
        r.click(r.button('Remove plugin'));
        expect(posts()).toEqual([]);
        listed = [];
        confirm(r);
        await settled();
        expect(posts()).toEqual([{ url: '/api/plugins/remove', body: { pluginId: 'idtech1' } }]);
        expect(window.location.hash).toBe('#settings/plugins');
        expect(r.text()).toContain('No plugins installed.');
    });

    it('stays on the page, with the reason, when the PC answers with a refusal', async () => {
        const r = await open();
        const net = vi.mocked(fetch);
        const was = net.getMockImplementation();
        net.mockImplementation((url, init) =>
            init?.method === 'POST' && url === '/api/plugins/remove'
                ? Promise.resolve(
                      new Response(JSON.stringify({ error: 'the folder is in use' }), {
                          status: 409,
                      }),
                  )
                : (was?.(url, init) ?? Promise.resolve(new Response('{}'))),
        );
        r.click(r.button('Remove plugin'));
        confirm(r);
        await settled();
        expect(window.location.hash).toBe('#settings/plugins/idtech1');
        expect(r.text()).toContain('the folder is in use');
        expect(r.text()).toContain('Version');
    });
});
