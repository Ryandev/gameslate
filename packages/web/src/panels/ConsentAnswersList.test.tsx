import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { useConsentAnswers } from '../hooks/useConsentAnswers.js';
import { render } from '../testing/render.js';
import { PluginsCard } from './PluginsCard.js';
import { ConsentAnswersList } from './ConsentAnswersList.js';

const forgetFor = (container: HTMLElement, label: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? undefined;

const row = (over: { offered?: boolean; answer?: 'allow' | 'never'; plugin?: string } = {}) => ({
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
                    error: null,
                    forget,
                }}
            />,
        );
        expect(r.text()).toContain('Majora with Plugin A: Allowed to read');
        expect(r.text()).toContain('Majora with B: Never read');
        r.click(forgetFor(r.container, 'Forget answer for Majora with B'));
        expect(forget).toHaveBeenCalledWith('B', 'g');
        /* a real button: reachable and pressed from the keyboard */
        expect(forgetFor(r.container, 'Forget answer for Majora with Plugin A')?.tagName).toBe(
            'BUTTON',
        );
        expect(forgetFor(r.container, 'Forget answer for Majora with Plugin A')?.tabIndex).toBe(0);
    });

    it("SETTINGS-119: a removed plugin's answers are listed apart as not offered now, with Forget", () => {
        const forget = vi.fn(() => Promise.resolve());
        const r = render(
            <ConsentAnswersList
                api={{ answers: [row({ offered: false })], error: null, forget }}
            />,
        );
        expect(r.text()).toContain('Answers, not offered now');
        r.click(r.button(/Forget answer/));
        expect(forget).toHaveBeenCalledWith('a', 'g');
    });

    it('SETTINGS-119: no answers draws nothing, and a problem is said', () => {
        const none = render(
            <ConsentAnswersList api={{ answers: [], error: null, forget: vi.fn() }} />,
        );
        expect(none.text()).toBe('');
        const bad = render(
            <ConsentAnswersList api={{ answers: null, error: 'HTTP 403', forget: vi.fn() }} />,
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
                return Promise.resolve(new Response(JSON.stringify({ answers: list })));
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
                    : new Response(JSON.stringify({ answers: [row()] })),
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

const noApi = (): PluginsApi => ({
    data: null,
    error: null,
    setFeature: vi.fn(),
    startJob: vi.fn(),
    cancelJob: vi.fn(),
    blockGame: vi.fn(),
    blockFolder: vi.fn(),
    preview: vi.fn(),
    install: vi.fn(),
    installKnown: vi.fn(),
    update: vi.fn(),
    rollback: vi.fn(),
    remove: vi.fn(),
    setHidden: vi.fn(),
    setAutoUpdate: vi.fn(),
    acceptFiles: vi.fn(),
});

describe('the Plugins card (SETTINGS-119)', () => {
    it('SETTINGS-119: a screen that may change settings lists the answers in Plugins; one that may not asks for nothing and shows none', async () => {
        const fetched = vi.fn(() =>
            Promise.resolve(new Response(JSON.stringify({ answers: [row()] }))),
        );
        vi.stubGlobal('fetch', fetched);
        const may = render(<PluginsCard mayChange api={noApi()} />);
        await act(async () => {});
        expect(may.text()).toContain('Majora with Plugin A: Allowed to read');
        may.unmount();
        fetched.mockClear();
        const readOnly = render(<PluginsCard mayChange={false} api={noApi()} />);
        await act(async () => {});
        expect(readOnly.text()).not.toContain('Majora');
        expect(fetched).not.toHaveBeenCalled();
    });
});
