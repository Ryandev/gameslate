import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull } from '@mabelguide/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { pluginsData, pluginView } from '../testing/plugins.js';
import { useConsentAnswers } from '../hooks/useConsentAnswers.js';
import { render } from '../testing/render.js';
import { PluginsPage } from './PluginsPage.js';
import { ConsentAnswersList } from './ConsentAnswersList.js';

const forgetFor = (container: HTMLElement, label: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? undefined;

const row = (
    over: { offered?: boolean; answer?: 'allow' | 'never' | 'some'; plugin?: string } = {},
) => ({
    plugin: { id: over.plugin ?? 'a', name: over.plugin ?? 'Plugin A' },
    game: { id: 'g', name: 'Majora' },
    answer: over.answer ?? 'allow',
    offered: over.offered ?? true,
});

afterEach(() => vi.unstubAllGlobals());

describe('the answers list (SETTINGS-119)', () => {
    it('SETTINGS-119: each answer shows the game, the plugin and the answer in plain words, with a button that forgets it', () => {
        const forget = vi.fn(() => Promise.resolve());
        const r = render(
            <ConsentAnswersList
                api={{
                    answers: [row(), row({ answer: 'never', plugin: 'B' })],
                    problem: null,
                    error: null,
                    forget,
                }}
            />,
        );
        expect(r.text()).toContain('MajoraPlugin A · Allowed to read');
        expect(r.text()).toContain('MajoraB · Never read');
        r.click(forgetFor(r.container, 'Forget answer for Majora with B'));
        expect(forget).toHaveBeenCalledWith('B', 'g');
        /* a real button: reachable and pressed from the keyboard */
        expect(forgetFor(r.container, 'Forget answer for Majora with Plugin A')?.tagName).toBe(
            'BUTTON',
        );
        expect(forgetFor(r.container, 'Forget answer for Majora with Plugin A')?.tabIndex).toBe(0);
    });

    it('SETTINGS-894: a plugin named as its game is said once', () => {
        const same = { ...row(), plugin: { id: 'a', name: 'Majora' } };
        const r = render(
            <ConsentAnswersList
                api={{ answers: [same], problem: null, error: null, forget: vi.fn() }}
            />,
        );
        expect(r.container.querySelector('.settings-row-title')?.textContent).toBe('Majora');
        expect(r.container.querySelector('.plugin-row-line')?.textContent).toBe('Allowed to read');
    });

    it("SETTINGS-119: a removed plugin's answers are listed apart as not offered now, with Forget", () => {
        const forget = vi.fn(() => Promise.resolve());
        const r = render(
            <ConsentAnswersList
                api={{ answers: [row({ offered: false })], problem: null, error: null, forget }}
            />,
        );
        expect(r.text()).toContain('Answers, not offered now');
        r.click(r.button(/Forget answer/));
        expect(forget).toHaveBeenCalledWith('a', 'g');
    });

    it('SETTINGS-119: no answers draws nothing, and a problem is said', () => {
        const none = render(
            <ConsentAnswersList
                api={{ answers: [], problem: null, error: null, forget: vi.fn() }}
            />,
        );
        expect(none.text()).toBe('');
        const bad = render(
            <ConsentAnswersList
                api={{ answers: null, problem: null, error: 'HTTP 403', forget: vi.fn() }}
            />,
        );
        expect(bad.text()).toContain('HTTP 403');
    });
});

describe('useConsentAnswers (SETTINGS-119)', () => {
    it('SETTINGS-119: reads the list, and Forget posts the plugin and game then reads again', async () => {
        let list = [row()];
        const calls: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init?: RequestInit) => {
                calls.push(
                    `${init?.method ?? 'GET'} ${url} ${typeof init?.body === 'string' ? init.body : ''}`,
                );
                if (url === '/api/plugins/consent-forget') list = [];
                return Promise.resolve(
                    new Response(JSON.stringify({ problem: null, answers: list })),
                );
            }),
        );
        const seen: { latest?: ReturnType<typeof useConsentAnswers> } = {};
        function Probe() {
            seen.latest = useConsentAnswers(true);
            return null;
        }
        render(<Probe />);
        await act(async () => {});
        expect(seen.latest?.answers).toHaveLength(1);
        await act(async () => seen.latest?.forget('a', 'g'));
        expect(calls).toContain('POST /api/plugins/consent-forget {"pluginId":"a","gameId":"g"}');
        expect(seen.latest?.answers).toEqual([]);
    });

    it('SETTINGS-119: a refused forget says why and keeps the list; nothing is read when not active', async () => {
        const fetched = vi.fn((url: string) =>
            Promise.resolve(
                url === '/api/plugins/consent-forget'
                    ? new Response(JSON.stringify({ error: 'that answer is not kept' }), {
                          status: 409,
                      })
                    : new Response(JSON.stringify({ problem: null, answers: [row()] })),
            ),
        );
        vi.stubGlobal('fetch', fetched);
        const seen: { latest?: ReturnType<typeof useConsentAnswers> } = {};
        function Probe({ on }: { on: boolean }) {
            seen.latest = useConsentAnswers(on);
            return null;
        }
        render(<Probe on={false} />);
        await act(async () => {});
        expect(fetched).not.toHaveBeenCalled();
        render(<Probe on />);
        await act(async () => {});
        await act(async () => seen.latest?.forget('a', 'g'));
        expect(seen.latest?.error).toBe('that answer is not kept');
        expect(seen.latest?.answers).toHaveLength(1);
    });
});

describe('where the list sits (SETTINGS-119)', () => {
    it('SETTINGS-119: each list is a card on a dark plate, never bare on the gold page', () => {
        const r = render(
            <ConsentAnswersList
                api={{
                    answers: [row(), row({ offered: false, plugin: 'B' })],
                    problem: null,
                    error: null,
                    forget: vi.fn(),
                }}
            />,
        );
        const lists = [...r.container.querySelectorAll('.consent-answers')];
        expect(lists).toHaveLength(2);
        expect(lists.every(l => l.querySelector('.settings-list > .settings-row'))).toBe(true);
        const css = fs
            .readFileSync(path.resolve(__dirname, 'settings-shell.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const card = [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)].find(
            ([, sel]) => sel?.trim() === '.settings-list',
        );
        expect(card?.[2]).toMatch(/background:\s*var\(--surface\)/);
    });
});

describe('what the list says and keeps (SETTINGS-119)', () => {
    it('SETTINGS-119: a game with Allow for some versions and Never for others says so, and a damaged file is said', () => {
        const r = render(
            <ConsentAnswersList
                api={{
                    answers: [row({ answer: 'some' })],
                    problem:
                        "Can't read what you allowed Mabel to read: reading-consents.json is damaged",
                    error: null,
                    forget: vi.fn(),
                }}
            />,
        );
        expect(r.text()).toContain('Allowed for some versions, never for others');
        expect(r.text()).not.toContain('Never read');
        expect(r.text()).toContain('reading-consents.json is damaged');
    });

    const stub = (
        handle: (url: string, init?: RequestInit) => Promise<Response>,
    ): { calls: string[] } => {
        const calls: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init?: RequestInit) => {
                calls.push(`${init?.method ?? 'GET'} ${url}`);
                return handle(url, init);
            }),
        );
        return { calls };
    };
    const mount = async () => {
        const seen: { latest?: ReturnType<typeof useConsentAnswers> } = {};
        function Probe() {
            seen.latest = useConsentAnswers(true);
            return null;
        }
        render(<Probe />);
        await act(async () => {});
        return seen;
    };
    const json = (body: unknown, status = 200) =>
        Promise.resolve(new Response(JSON.stringify(body), { status }));

    it('SETTINGS-119: reads again every five seconds while open', async () => {
        vi.useFakeTimers();
        try {
            const { calls } = stub(() => json({ problem: null, answers: [] }));
            await mount();
            expect(calls).toEqual(['GET /api/plugins/answers']);
            await act(async () => {
                await vi.advanceTimersByTimeAsync(5000);
            });
            expect(calls).toEqual(['GET /api/plugins/answers', 'GET /api/plugins/answers']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('SETTINGS-119: why a forget failed stays through the next poll, and the list is read again after it', async () => {
        vi.useFakeTimers();
        try {
            const { calls } = stub(url =>
                url === '/api/plugins/consent-forget'
                    ? json({ error: "Can't save what you allowed Mabel to read" }, 409)
                    : json({ problem: null, answers: [row()] }),
            );
            const seen = await mount();
            await act(async () => seen.latest?.forget('a', 'g'));
            expect(calls.at(-1)).toBe('GET /api/plugins/answers');
            await act(async () => {
                await vi.advanceTimersByTimeAsync(5000);
            });
            expect(seen.latest?.error).toBe("Can't save what you allowed Mabel to read");
        } finally {
            vi.useRealTimers();
        }
    });

    it('SETTINGS-119: a poll that began before a forget does not put the row back', async () => {
        const slow: { done?: () => void } = {};
        let first = true;
        stub(url => {
            if (url === '/api/plugins/consent-forget') return json({ ok: true });
            if (first) {
                first = false;
                return new Promise<Response>(resolve => {
                    slow.done = () =>
                        resolve(new Response(JSON.stringify({ problem: null, answers: [row()] })));
                });
            }
            return json({ problem: null, answers: [] });
        });
        const seen = await mount();
        await act(async () => seen.latest?.forget('a', 'g'));
        expect(seen.latest?.answers).toEqual([]);
        act(() => slow.done?.());
        await act(async () => {});
        expect(seen.latest?.answers).toEqual([]);
    });
});

const noApi = (): PluginsApi => ({
    data: null,
    error: null,
    startJob: vi.fn(),
    cancelJob: vi.fn(),
    blockGame: vi.fn(),
    isSaving: () => false,
    blockFolder: vi.fn(),
    preview: vi.fn(),
    install: vi.fn(),
    installKnown: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    setHidden: vi.fn(),
    setAutoUpdate: vi.fn(),
    acceptFiles: vi.fn(),
    answerFolder: vi.fn(async () => {}),
    listPlugins: vi.fn(),
    enableMaps: vi.fn(async () => {}),
    buildAnswer: vi.fn(async () => {}),
});

/* what Permissions says of the game: its status, its switches, or no listing at all */
type PermissionsSays = 'blocked' | 'allowed' | 'not-listed' | 'unanswered' | 'failing';

const permissionsGame = (status: 'blocked' | 'allowed') => {
    const sw = (on: boolean) => ({ on, usable: true });
    return {
        gameId: 'g',
        title: 'Majora',
        plugin: { id: 'idtech1', name: 'idtech1' },
        status,
        problem: null,
        filesAgain: false,
        switches: {
            read: sw(true),
            live: sw(true),
            folders: [{ folder: '~/Games/Majora', ...sw(status === 'allowed'), sharedWith: [] }],
        },
    };
};

describe('the Plugins page says what Permissions says (SETTINGS-668, 710, 711)', () => {
    const pageWith = async (says: PermissionsSays, answer: 'allow' | 'never' | 'some') => {
        let release = () => {};
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                if (url !== '/api/permissions')
                    return Promise.resolve(
                        new Response(
                            JSON.stringify({
                                problem: null,
                                answers: [row({ plugin: 'idtech1', answer })],
                            }),
                        ),
                    );
                if (says === 'unanswered')
                    return new Promise<Response>(resolve => {
                        release = () => resolve(new Response('{"error":"late"}', { status: 500 }));
                    });
                if (says === 'failing')
                    return Promise.resolve(new Response('{"error":"no"}', { status: 500 }));
                const games = says === 'not-listed' ? [] : [permissionsGame(says)];
                return Promise.resolve(new Response(JSON.stringify({ problem: null, games })));
            }),
        );
        const game = pluginView().games[0];
        guardNotNull(game, 'the fixture has a game');
        /* the plugins' own `blocked` is false: only the main switch is read from it */
        const data = pluginsData({
            plugins: [pluginView({ id: 'idtech1', games: [{ ...game, id: 'g', blocked: false }] })],
        });
        const r = render(<PluginsPage mayChange api={{ ...noApi(), data }} />);
        await act(async () => {});
        const text = r.text();
        r.unmount();
        /* the read that never came back is let go, so the next page doesn't join it */
        release();
        await act(async () => {});
        return text;
    };

    it('SETTINGS-668, SETTINGS-710: a game Permissions says is Blocked (live on, folders all off) says Blocked, not Allowed to read', async () => {
        for (const answer of ['allow', 'some'] as const) {
            const text = await pageWith('blocked', answer);
            expect(text).toContain('Majoraidtech1 · Blocked, so nothing is read');
            expect(text).not.toContain('Allowed to read');
        }
    });

    it('SETTINGS-668, SETTINGS-710: a game not blocked, one Permissions does not list, and a Never, read as before', async () => {
        expect(await pageWith('allowed', 'allow')).toContain('Majoraidtech1 · Allowed to read');
        expect(await pageWith('not-listed', 'allow')).toContain('Majoraidtech1 · Allowed to read');
        expect(await pageWith('blocked', 'never')).toContain('Majoraidtech1 · Never read');
    });

    it('SETTINGS-711: before Permissions answers, and while it keeps failing, an Allow is never said as Allowed to read', async () => {
        for (const says of ['unanswered', 'failing'] as const) {
            const text = await pageWith(says, 'allow');
            expect(text).toContain('Majoraidtech1 · Not known yet whether it is blocked');
            expect(text).not.toContain('Allowed to read');
        }
        expect(await pageWith('unanswered', 'never')).toContain('Majoraidtech1 · Never read');
    });
});

describe('the Plugins page (SETTINGS-119)', () => {
    it('SETTINGS-119: a screen that may change settings lists the answers in Plugins; one that may not asks for nothing and shows none', async () => {
        const fetched = vi.fn((url: string) =>
            Promise.resolve(
                new Response(
                    JSON.stringify(
                        url === '/api/permissions'
                            ? { problem: null, games: [] }
                            : { problem: null, answers: [row()] },
                    ),
                ),
            ),
        );
        vi.stubGlobal('fetch', fetched);
        const may = render(<PluginsPage mayChange api={noApi()} />);
        await act(async () => {});
        expect(may.text()).toContain('MajoraPlugin A · Allowed to read');
        may.unmount();
        fetched.mockClear();
        const readOnly = render(<PluginsPage mayChange={false} api={noApi()} />);
        await act(async () => {});
        expect(readOnly.text()).not.toContain('Majora');
        expect(fetched).not.toHaveBeenCalled();
    });
});
