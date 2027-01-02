import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { usePlugins, type PluginsApi } from './usePlugins.js';

const empty = {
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
};
const preview = {
    url: 'https://example.com/manifest.json',
    kind: 'manifest',
    id: 'p',
    name: 'P',
    version: '1.0.0',
    games: [],
    permissions: [],
    files: [],
    sha256: 'a'.repeat(64),
    checksum: 'manifest',
    replaces: null,
    knownAs: null,
};

afterEach(() => vi.unstubAllGlobals());

function stubFetch(routes: Record<string, { status: number; body: unknown }>) {
    const calls: Array<{ url: string; body: unknown; token: string | null }> = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            const headers = new Headers(init?.headers);
            const body = typeof init?.body === 'string' ? init.body : null;
            calls.push({
                url,
                body: body === null ? null : JSON.parse(body),
                token: headers.get('x-mabel-token'),
            });
            const route = routes[url] ?? { status: 200, body: { ok: true } };
            return Promise.resolve(
                new Response(JSON.stringify(route.body), { status: route.status }),
            );
        }),
    );
    return calls;
}

async function mount(open: boolean, mayChange = true): Promise<{ api: () => PluginsApi }> {
    let latest: PluginsApi | null = null;
    function Probe() {
        latest = usePlugins(open, mayChange);
        return null;
    }
    render(<Probe />);
    await act(async () => {});
    return {
        api: () => {
            if (!latest) throw new Error('not rendered');
            return latest;
        },
    };
}

const SHOWN = 'e'.repeat(64);

describe('usePlugins', () => {
    it('asks the daemon to check for plugin updates when the cog opens', async () => {
        const calls = stubFetch({ '/api/plugins': { status: 200, body: empty } });
        await mount(true);
        expect(calls.filter(c => c.url === '/api/plugins/check')).toEqual([
            { url: '/api/plugins/check', body: {}, token: null },
        ]);
    });

    /* PAIRING-23: no pairing token since 2026-12-12: a paired device's key is its HttpOnly
     * cookie, which the page never sees */
    it('PAIRING-23: sends no token, on the list or a change', async () => {
        const calls = stubFetch({ '/api/plugins': { status: 200, body: empty } });
        await mount(true);
        expect(calls.length).toBeGreaterThan(1);
        expect(calls.every(c => c.token === null)).toBe(true);
    });

    /* 2026-12-06: a refused build showed at the top of the section, out of view of the tap */
    it("throws a refused build's reason to the row, not the section", async () => {
        stubFetch({
            '/api/plugins': { status: 200, body: empty },
            '/api/jobs/start': { status: 409, body: { error: 'a build is already running' } },
        });
        const { api } = await mount(true);
        await act(async () => {
            await expect(api().startJob('g', '~/games')).rejects.toThrow(
                'a build is already running',
            );
        });
        expect(api().error).toBeNull();
    });

    it("GAMEDIR-08: throws the daemon's refusal of a folder answer to the row, not the section", async () => {
        const calls = stubFetch({
            '/api/plugins': { status: 200, body: empty },
            '/api/plugins/game-folder': {
                status: 400,
                body: { error: 'that folder is no longer the one offered' },
            },
        });
        const { api } = await mount(true);
        await act(async () => {
            await expect(api().answerFolder('g', 'offer-1', true)).rejects.toThrow(
                'that folder is no longer the one offered',
            );
        });
        expect(api().error).toBeNull();
        expect(calls.find(c => c.url === '/api/plugins/game-folder')?.body).toEqual({
            gameId: 'g',
            id: 'offer-1',
            use: true,
        });
    });

    it('PAIRING-17: an unpaired device reads the list but never asks for the check, which it would be refused', async () => {
        const calls = stubFetch({ '/api/plugins': { status: 200, body: empty } });
        await mount(true, false);
        expect(calls.map(c => c.url)).toContain('/api/plugins');
        expect(calls.filter(c => c.url === '/api/plugins/check')).toEqual([]);
    });

    it('does not check while the cog is closed', async () => {
        const calls = stubFetch({ '/api/plugins': { status: 200, body: empty } });
        await mount(false);
        expect(calls).toEqual([]);
    });

    it("returns a preview, or throws the daemon's reason", async () => {
        stubFetch({
            '/api/plugins': { status: 200, body: empty },
            '/api/plugins/preview': {
                status: 200,
                body: {
                    preview,
                    fetches: {
                        url: preview.url,
                        host: 'example.com',
                        replacesUrl: null,
                        replacesNoAddress: null,
                    },
                    shown: SHOWN,
                },
            },
        });
        const { api } = await mount(true);
        let got: unknown;
        await act(async () => {
            got = await api().preview(preview.url);
        });
        expect(got).toEqual({ ...preview, cameFrom: null, shown: SHOWN });
        stubFetch({
            '/api/plugins': { status: 200, body: empty },
            '/api/plugins/preview': { status: 409, body: { error: 'only https URLs are fetched' } },
        });
        await act(async () => {
            await expect(api().preview('http://x')).rejects.toThrow('only https URLs are fetched');
        });
    });

    it.each([
        ['a line break', 'https://a.example/m\nhttps://b.example/'],
        ['a mark that turns the text round', 'https://a.example/\u202egro.elpmaxe'],
        ['a space', 'https://a.example/m and more'],
        ['another scheme', 'javascript:alert(1)'],
    ])('PLUGINS-104: an address with %s is never shown, old or new', async (_what, url) => {
        const plain = {
            url: preview.url,
            host: 'example.com',
            replacesUrl: null,
            replacesNoAddress: null,
        };
        for (const body of [
            { preview, fetches: { ...plain, replacesUrl: url }, shown: SHOWN },
            { preview: { ...preview, url }, fetches: plain, shown: SHOWN },
        ]) {
            stubFetch({
                '/api/plugins': { status: 200, body: empty },
                '/api/plugins/preview': { status: 200, body },
            });
            const { api } = await mount(true);
            await act(async () => {
                await expect(api().preview(preview.url)).rejects.toThrow(
                    'not a plain https address',
                );
            });
        }
    });

    it('PLUGINS-104: a preview carries the address the plugin was added from before', async () => {
        const replacesUrl =
            'https://github.com/o/mabel-demo/releases/latest/download/manifest.json';
        stubFetch({
            '/api/plugins': { status: 200, body: empty },
            '/api/plugins/preview': {
                status: 200,
                body: {
                    preview,
                    fetches: {
                        url: preview.url,
                        host: 'example.com',
                        replacesUrl,
                        replacesNoAddress: null,
                    },
                    shown: SHOWN,
                },
            },
        });
        const { api } = await mount(true);
        await act(async () => {
            expect(await api().preview(preview.url)).toEqual({
                ...preview,
                cameFrom: { url: replacesUrl },
                shown: SHOWN,
            });
        });
    });

    it("FILES-08: sends the grants shown, and throws the daemon's reason", async () => {
        const grants = [{ folder: '~/Games/x', pattern: '*.wad' }];
        const calls = stubFetch({ '/api/plugins': { status: 200, body: empty } });
        const { api } = await mount(true);
        await act(async () => {
            await api().acceptFiles('p', grants);
        });
        expect(calls.filter(c => c.url === '/api/plugins/files').map(c => c.body)).toEqual([
            { pluginId: 'p', grants },
        ]);
        stubFetch({
            '/api/plugins': { status: 200, body: empty },
            '/api/plugins/files': {
                status: 409,
                body: { error: 'This plugin changed: look at its files again' },
            },
        });
        await act(async () => {
            await expect(api().acceptFiles('p', grants)).rejects.toThrow('This plugin changed');
        });
    });

    it('SETTINGS-292, 415: a files answer for a game carries the game’s id, and one for the plugin alone carries none', async () => {
        const grants = [{ folder: '~/Games/x', pattern: '*.wad' }];
        const calls = stubFetch({ '/api/plugins': { status: 200, body: empty } });
        const { api } = await mount(true);
        await act(async () => {
            await api().acceptFiles('p', grants, 'doom');
            await api().acceptFiles('p', grants);
        });
        expect(calls.filter(c => c.url === '/api/plugins/files').map(c => c.body)).toEqual([
            { pluginId: 'p', grants, gameId: 'doom' },
            { pluginId: 'p', grants },
        ]);
    });

    it('FIRSTRUN-12: a Not now is posted for the game and plugin, and every reader of the PC’s plugins on the page reads it at once, not at its next poll', async () => {
        const calls = stubFetch({ '/api/plugins': { status: 200, body: empty } });
        const seen: Array<PluginsApi | null> = [null, null];
        function Probe(props: { at: 0 | 1 }) {
            seen[props.at] = usePlugins(true, false);
            return null;
        }
        render(
            <>
                <Probe at={0} />
                <Probe at={1} />
            </>,
        );
        await act(async () => {});
        const reads = () => calls.filter(c => c.url === '/api/plugins').length;
        const before = reads();
        await act(async () => {
            await seen[0]?.buildAnswer('oot', 'soh', true);
        });
        expect(calls.filter(c => c.url === '/api/build-question').map(c => c.body)).toEqual([
            { gameId: 'oot', pluginId: 'soh', declined: true },
        ]);
        /* one read for the reader that made the change, and one for the other, at once */
        expect(reads() - before).toBeGreaterThanOrEqual(3);
    });

    it("FIRSTRUN-12: a refused Not now is thrown with the PC's reason", async () => {
        stubFetch({
            '/api/plugins': { status: 200, body: empty },
            '/api/build-question': { status: 400, body: { error: 'no plugin offers that game' } },
        });
        const { api } = await mount(true);
        await act(async () => {
            await expect(api().buildAnswer('x', 'soh', true)).rejects.toThrow(
                'no plugin offers that game',
            );
        });
    });

    /* a failed action's reason stays shown; the next good poll doesn't clear it */
    it('keeps an action error through the next poll', async () => {
        stubFetch({
            '/api/plugins': { status: 200, body: empty },
            '/api/plugins/remove': { status: 409, body: { error: "p wasn't added by URL" } },
        });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const { api } = await mount(true);
            await act(async () => {
                await api().remove('p');
            });
            expect(api().error).toBe("p wasn't added by URL");
            await act(async () => {
                vi.advanceTimersByTime(5000);
                await Promise.resolve();
            });
            expect(api().error).toBe("p wasn't added by URL");
        } finally {
            vi.useRealTimers();
        }
    });
});
