import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoFrame, DemoLoading } from './DemoLoading.js';
import { downloads } from './downloads.js';
import { engineBridge } from './engineBridge.js';
import { loadSteps, type LoadSteps } from './loadSteps.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PATHS = {
    engineFiles: ['engine/e.wasm', 'engine/e.js'],
    gameFiles: ['game/g.wad'],
    sandbox: ['assets/q.wasm'],
};
const SIZES = {
    'engine/e.wasm': 2_000_000,
    'engine/e.js': 500_000,
    'game/g.wad': 28_800_000,
    'assets/q.wasm': 500_000,
};

beforeEach(() => {
    loadSteps.reset();
    downloads.reset();
});
afterEach(() => {
    vi.useRealTimers();
    loadSteps.reset();
    downloads.reset();
    engineBridge.setStatus({ state: 'recorded' });
});

function show() {
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(<DemoLoading paths={PATHS} sizes={SIZES} />));
    return { host, root };
}

const bar = (host: HTMLElement) => host.querySelector<HTMLElement>('.demo-progress');
const row = (host: HTMLElement, id: string) => host.querySelector(`[data-step=${id}]`);
const stepState = (host: HTMLElement, id: string) => row(host, id)?.getAttribute('data-state');
const status = (host: HTMLElement) => host.querySelector('[role=status]')?.textContent;

/* a download that has read `loaded` bytes so far, as the page's store holds it */
function reading(path: string, loaded: number): Promise<ArrayBuffer> {
    const total = SIZES[path as keyof typeof SIZES];
    const body = new ReadableStream<Uint8Array>({
        start(c) {
            c.enqueue(new Uint8Array(loaded));
        },
    });
    return downloads.track(path, total, new Response(body));
}

const settle = (steps: Partial<Record<keyof LoadSteps, Parameters<typeof loadSteps.set>[1]>>) =>
    act(() => {
        for (const [id, state] of Object.entries(steps))
            loadSteps.set(id as keyof LoadSteps, state);
    });

describe('the loading list', () => {
    it('DEMO-34: a download under way has a bar of its bytes read of the size the build wrote (the count itself is said on the stage, once), and the one live message does not change with the bytes', async () => {
        const { host, root } = show();
        const said = status(host);
        await act(async () => {
            void reading('game/g.wad', 12_345_678);
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        const game = row(host, 'gameFiles');
        expect(game?.textContent).not.toContain('MB');
        const gameBar = game?.querySelector('[role=progressbar]');
        expect(gameBar?.getAttribute('aria-valuenow')).toBe('12345678');
        expect(gameBar?.getAttribute('aria-valuemax')).toBe('28800000');
        expect(gameBar?.getAttribute('aria-valuetext')).toBe('12.3 of 28.8 MB');
        expect(gameBar?.querySelector('span')?.getAttribute('style')).toContain('width: 43%');
        /* the engine's two files are counted together, against both sizes, before either starts */
        expect(
            row(host, 'engineFiles')
                ?.querySelector('[role=progressbar]')
                ?.getAttribute('aria-valuetext'),
        ).toBe('0.0 of 2.5 MB');
        /* the overall bar moves with the steps under way, not only when one is through */
        const overall = host.querySelector('.demo-progress-fill')?.getAttribute('style') ?? '';
        expect(overall).not.toContain('width: 0%');
        expect(status(host)).toBe(said);
        act(() => root.unmount());
    });

    it('DEMO-44: the list has no row, bar or sentence for the map build, so its count is on the page only in the app', () => {
        const { host, root } = show();
        act(() => loadSteps.setMapProgress({ done: 12, total: 40 }));
        settle({ map: 'working' });
        expect(row(host, 'map')).toBeNull();
        expect(host.textContent).not.toMatch(/map|12 of 40|parts/i);
        expect(status(host)).not.toMatch(/map/i);
        act(() => root.unmount());
    });

    it('DEMO-44: a failed map step does not hold the app dimmed or the list open once the live reading has come', () => {
        const host = document.createElement('div');
        const root = createRoot(host);
        act(() =>
            root.render(
                <DemoFrame paths={PATHS} sizes={SIZES}>
                    <button>app</button>
                </DemoFrame>,
            ),
        );
        settle({
            engineFiles: 'done',
            gameFiles: 'done',
            sandbox: 'done',
            engine: 'done',
            live: 'working',
            map: 'failed',
        });
        expect(row(host, 'live')?.getAttribute('data-state')).toBe('working');
        const body = host.querySelector<HTMLElement>('[data-testid=demo-app-body]');
        const stack = host.querySelector<HTMLElement>('.demo-app-stack');
        /* the control: before the reading comes the app is inert and dimmed, so the checks after it mean something */
        expect(body?.hasAttribute('inert')).toBe(true);
        expect(stack?.getAttribute('data-loading')).toBe('true');
        act(() => engineBridge.setStatus({ state: 'running', readings: 1 }));
        expect(body?.hasAttribute('inert')).toBe(false);
        expect(stack?.getAttribute('data-loading')).toBe('false');
        expect(host.querySelector('[data-testid=demo-loading]')).toBeNull();
        act(() => root.unmount());
    });

    it('DEMO-44: until the app is connected it is dimmed and inert with the list on top of it, and then the list is gone and the app is as it is', () => {
        const host = document.createElement('div');
        const root = createRoot(host);
        act(() =>
            root.render(
                <DemoFrame paths={PATHS} sizes={SIZES}>
                    <button>app</button>
                </DemoFrame>,
            ),
        );
        const body = () => host.querySelector<HTMLElement>('[data-testid=demo-app-body]');
        const frame = () => host.querySelector<HTMLElement>('.demo-app-stack');
        expect(body()?.hasAttribute('inert')).toBe(true);
        expect(frame()?.getAttribute('data-loading')).toBe('true');
        expect(host.querySelector('[data-testid=demo-loading]')).not.toBeNull();
        /* the list is a sibling of the app, not inside it */
        expect(body()?.querySelector('[data-testid=demo-loading]')).toBeNull();
        settle({
            engineFiles: 'done',
            gameFiles: 'done',
            sandbox: 'done',
            engine: 'done',
            live: 'working',
        });
        expect(body()?.hasAttribute('inert')).toBe(true);
        act(() => engineBridge.setStatus({ state: 'running', readings: 1 }));
        expect(body()?.hasAttribute('inert')).toBe(false);
        expect(frame()?.getAttribute('data-loading')).toBe('false');
        expect(host.querySelector('[data-testid=demo-loading]')).toBeNull();
        act(() => root.unmount());
    });

    it('DEMO-32: the bar counts the five steps really through, each step says its state, the message follows the step under way, and the list is gone when all are', () => {
        const { host, root } = show();
        const value = () => bar(host)?.getAttribute('aria-valuenow');
        expect(bar(host)?.getAttribute('aria-valuemax')).toBe('5');
        expect(value()).toBe('0');
        expect(stepState(host, 'engineFiles')).toBe('working');
        expect(stepState(host, 'engine')).toBe('waiting');
        expect(status(host)).toBe('Downloading what the demo runs on. Nothing is installed.');
        settle({ engineFiles: 'done', gameFiles: 'done', sandbox: 'done', engine: 'working' });
        expect(value()).toBe('3');
        expect(bar(host)?.getAttribute('aria-valuetext')).toBe('3 of 5 steps done');
        expect(status(host)).toBe('Starting the game engine in your browser…');
        settle({ engine: 'done', live: 'working' });
        expect(value()).toBe('4');
        expect(status(host)).toBe('Connecting the app to the game…');
        /* the live line has started but has read nothing yet: still connecting */
        act(() => engineBridge.setStatus({ state: 'running', readings: 0 }));
        expect(value()).toBe('4');
        act(() => engineBridge.setStatus({ state: 'running', readings: 1 }));
        expect(host.querySelector('[data-testid=demo-loading]')).toBeNull();
        act(() => root.unmount());
    });

    it.each([
        ['no engine in the build', 'skipped', 'not in this build', 'skipped'],
        ['an engine that failed', 'failed', 'failed', 'skipped'],
    ] as const)(
        'DEMO-32: with %s the live step does not wait for a reading that cannot come',
        (_name, engine, word, live) => {
            const { host, root } = show();
            settle({ engine, live: 'working' });
            expect(row(host, 'engine')?.querySelector('.demo-step-state')?.textContent).toBe(word);
            expect(stepState(host, 'live')).toBe(live);
            act(() => root.unmount());
        },
    );

    it('DEMO-32: each step says its state once, on the right: the Missions tick when done, a word only when skipped or failed', () => {
        const { host, root } = show();
        settle({ engine: 'done', live: 'working' });
        expect(row(host, 'engine')?.querySelector('.guide-mark.is-done')?.textContent).toBe('✓');
        expect(row(host, 'engine')?.querySelector('.demo-step-state')).toBeNull();
        /* in progress and waiting are the row's ink, said to a reader only */
        expect(
            row(host, 'live')?.querySelector('.demo-step-state.visually-hidden')?.textContent,
        ).toBe('in progress');
        expect(
            row(host, 'sandbox')?.querySelector('.demo-step-state.visually-hidden')?.textContent,
        ).toBe('in progress');
        settle({ live: 'failed' });
        const failed = row(host, 'live')?.querySelector('.demo-step-state');
        expect(failed?.textContent).toBe('failed');
        expect(failed?.classList.contains('visually-hidden')).toBe(false);
        act(() => root.unmount());
    });

    it('DEMO-32: a live reading that stopped settles the step as failed', () => {
        const { host, root } = show();
        act(() => {
            loadSteps.set('live', 'working');
            engineBridge.setStatus({ state: 'failed', message: 'x' });
        });
        expect(stepState(host, 'live')).toBe('failed');
        act(() => root.unmount());
    });
});
