import { createHash } from 'node:crypto';
import type { GamePhase } from '@gameslate/sdk';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EnginePin } from './engineBuild.js';
import { engineBridge } from './engineBridge.js';
import { EnginePane, type EngineFiles } from './EnginePane.js';
import { ENGINE_JS_PATH, ENGINE_WASM_PATH } from './engineGuard.js';
import { downloads } from './downloads.js';
import { loadSteps } from './loadSteps.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const WASM = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const JS = new TextEncoder().encode('var Module = {};');
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const PIN = { wasmSha256: sha(WASM), jsSha256: sha(JS) };
const info = { ...PIN, sourceOffer: 'engine/source/' };
const FILES: EngineFiles = {
    sizes: { [ENGINE_WASM_PATH]: WASM.length, [ENGINE_JS_PATH]: JS.length },
    gamePaths: [],
    gameFile: () => null,
};

async function mount(
    status: number,
    expected: EnginePin = PIN,
    body: string = JSON.stringify(info),
    files: EngineFiles = FILES,
) {
    /* the description answers `status`; the files, when asked for, are the ones the pin names */
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string) =>
            Promise.resolve(
                url.endsWith('.wasm')
                    ? new Response(WASM)
                    : url.endsWith('.js')
                      ? new Response(JS)
                      : new Response(body, { status }),
            ),
        ),
    );
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
        root.render(<EnginePane pin={expected} files={files} />);
    });
    /* the description is read, the engine's files are hashed, then the pane redraws */
    /* polled with room for a loaded machine: a fetch and two hashes, then the pane redraws */
    await vi.waitFor(
        async () => {
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 10));
            });
            expect(host.textContent).not.toMatch(/Loading the engine/);
        },
        { timeout: 20000, interval: 10 },
    );
    return { host, unmount: () => act(() => root.unmount()) };
}

/* the mount polls for up to 20 s on a loaded machine */
vi.setConfig({ testTimeout: 30000 });

afterEach(() => {
    vi.unstubAllGlobals();
    engineBridge.publish(null);
    loadSteps.reset();
    downloads.reset();
});

describe('the engine pane', () => {
    it('DEMO-28: the cartoon-violence note is above the game, with nothing to click through', async () => {
        const { host, unmount } = await mount(200);
        const note = host.querySelector('[data-testid=content-note]');
        expect(note?.textContent).toContain('Contains cartoon violence');
        expect(note?.textContent).toBe(
            'Contains cartoon violence: Freedoom is a Doom-style shooter.',
        );
        /* a rating nobody published is not claimed */
        expect(note?.textContent).not.toMatch(/rated|rating|ESRB/i);
        const frame = host.querySelector('iframe');
        expect(frame).not.toBeNull();
        expect(
            note && frame && note.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(note?.querySelector('button')).toBeNull();
        unmount();
    });

    it('DEMO-19: with no engine in the build the page says so and offers no frame', async () => {
        const { host, unmount } = await mount(404);
        expect(host.querySelector('iframe')).toBeNull();
        expect(host.textContent).toContain('not part of this build');
        unmount();
    });

    it('DEMO-04: an engine that is not the pinned build gets no frame and the page says why', async () => {
        const { host, unmount } = await mount(200, { ...PIN, jsSha256: 'b'.repeat(64) });
        expect(host.querySelector('iframe')).toBeNull();
        expect(host.textContent).toContain('The engine was not started');
        unmount();
    });

    it.each([
        ['an HTTP error', 500, 'oops'],
        ['a malformed description', 200, '{"wasmSha256":"short"}'],
        ['a description that is not JSON', 200, 'not json'],
    ])('DEMO-19: %s is shown as broken, never as absent', async (_name, status, body) => {
        const { host, unmount } = await mount(status, PIN, body);
        expect(host.querySelector('iframe')).toBeNull();
        expect(host.textContent).toContain('could not be started');
        expect(host.textContent).not.toContain('not part of this build');
        unmount();
    });

    it("DEMO-23: once the engine runs (its frame's first report, not its load) the page publishes its window and the verified build for the live line, and for a refused engine nothing", async () => {
        const ok = await mount(200);
        expect(engineBridge.current()).toBeNull();
        const frame = ok.host.querySelector('iframe');
        act(() => {
            frame?.dispatchEvent(new Event('load'));
        });
        /* loaded, but waiting for its game's files: no game in its memory yet */
        expect(engineBridge.current()).toBeNull();
        act(() => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: { type: 'gameslate-demo:tics', tics: 35 },
                    origin: window.location.origin,
                    source: frame?.contentWindow,
                }),
            );
        });
        expect(engineBridge.current()?.window).toBe(frame?.contentWindow);
        expect(engineBridge.current()?.info.wasmSha256).toBe(PIN.wasmSha256);
        ok.unmount();
        engineBridge.publish(null);
        const refused = await mount(200, { ...PIN, jsSha256: 'b'.repeat(64) });
        expect(refused.host.querySelector('iframe')).toBeNull();
        expect(engineBridge.current()).toBeNull();
        refused.unmount();
    });

    it('DEMO-32: an engine that stops (its frame says so) fails the step rather than leave it waiting; another window cannot', async () => {
        const { host, unmount } = await mount(200);
        const stop = (source: unknown, origin: string) =>
            act(() => {
                window.dispatchEvent(
                    new MessageEvent('message', {
                        data: { type: 'gameslate-demo:stopped' },
                        origin,
                        source: source as MessageEventSource,
                    }),
                );
            });
        const frameWindow = host.querySelector('iframe')?.contentWindow;
        stop(window, window.location.origin);
        stop(frameWindow, 'https://evil.example');
        expect(loadSteps.get().engine).toBe('working');
        stop(frameWindow, window.location.origin);
        expect(loadSteps.get().engine).toBe('failed');
        unmount();
    });

    const tic = (host: HTMLElement) =>
        act(() => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: { type: 'gameslate-demo:tics', tics: 35 },
                    origin: window.location.origin,
                    source: host.querySelector('iframe')?.contentWindow,
                }),
            );
        });

    it('DEMO-30: Start playing waits until the engine is running, then asks the frame (only) to start a new game and puts the keys on it', async () => {
        const { host, unmount } = await mount(200);
        const frame = host.querySelector('iframe');
        const frameWindow = frame?.contentWindow;
        if (!frame || !frameWindow) throw new Error('no engine frame');
        const asked = vi.spyOn(frameWindow, 'postMessage');
        const focusFrame = vi.spyOn(frame, 'focus');
        /* jsdom has no window focus: the call is the point */
        const focusWindow = vi.spyOn(frameWindow, 'focus').mockImplementation(() => undefined);
        const button = () => host.querySelector<HTMLButtonElement>('[data-testid=start-playing]');
        expect(button()?.disabled).toBe(true);
        tic(host);
        expect(button()?.textContent).toBe('Start playing');
        act(() => button()?.click());
        expect(asked).toHaveBeenCalledExactlyOnceWith(
            { type: 'gameslate-demo:start' },
            window.location.origin,
        );
        expect(focusFrame).toHaveBeenCalledOnce();
        expect(focusWindow).toHaveBeenCalledOnce();
        expect(button()?.textContent).toBe('Starting…');
        expect(button()?.disabled).toBe(true);
        /* started, but the frame has not said it has the keyboard */
        expect(host.querySelector('[data-testid=keyboard-hint]')?.textContent).toBe(
            'Click the game to play with the keyboard: arrows or W A S D to move, Ctrl to fire, Space to open doors, Shift to run.',
        );
        unmount();
    });

    it('DEMO-30: once the app reads a level the button says Playing, and it is back when the game returns to its title screen; an attract demo on a level is not playing', async () => {
        const { host, unmount } = await mount(200);
        tic(host);
        const button = () => host.querySelector<HTMLButtonElement>('[data-testid=start-playing]');
        const reading = (phase: GamePhase, locationId: string) =>
            act(() =>
                engineBridge.setStatus({
                    state: 'running',
                    readings: 1,
                    last: { phase, locationId, x: 0, y: 0, heading: 0 },
                }),
            );
        /* the attract demo: the title screen's phase, at the demo's level, its marine moving */
        reading('title', 'doom.e1m1');
        expect([button()?.textContent, button()?.disabled]).toEqual(['Start playing', false]);
        reading('in_stage', 'freedoom1.e1m1');
        expect([button()?.textContent, button()?.disabled]).toEqual(['Playing', true]);
        reading('title', 'title');
        expect([button()?.textContent, button()?.disabled]).toEqual(['Start playing', false]);
        unmount();
    });

    it('DEMO-31: a press anywhere outside the game takes the keyboard back from it; one on the game does not', async () => {
        const { host, unmount } = await mount(200);
        const frame = host.querySelector('iframe');
        if (!frame) throw new Error('no engine frame');
        const blur = vi.spyOn(frame, 'blur');
        /* a click on the game leaves its canvas focused inside the frame */
        const doc = frame.contentDocument;
        if (!doc) throw new Error('no frame document');
        doc.open();
        doc.write('<button id="canvas">game</button>');
        doc.close();
        const inside = doc.getElementById('canvas');
        inside?.focus();
        expect(frame.contentDocument?.activeElement).toBe(inside);
        const outside = document.createElement('p');
        document.body.append(outside);
        frame.focus();
        expect(document.activeElement).toBe(frame);
        act(() => {
            frame.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        });
        expect(blur).not.toHaveBeenCalled();
        act(() => {
            outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        });
        expect(blur).toHaveBeenCalledOnce();
        expect(frame.contentDocument?.activeElement).not.toBe(inside);
        outside.remove();
        unmount();
    });

    it('DEMO-30: with no engine there is no Start button', async () => {
        const { host, unmount } = await mount(404);
        expect(host.querySelector('[data-testid=start-playing]')).toBeNull();
        unmount();
    });

    it('DEMO-31: on a touch screen, with no touch pad, the hint says the game is to watch and is played with a keyboard', async () => {
        vi.stubGlobal('matchMedia', (query: string) =>
            Object.assign(new EventTarget(), {
                matches: query === '(pointer: coarse)',
                media: query,
                onchange: null,
                addListener: () => undefined,
                removeListener: () => undefined,
            }),
        );
        const { host, unmount } = await mount(200);
        const hint = () => host.querySelector('[data-testid=keyboard-hint]');
        expect(hint()?.textContent).toBe(
            'Watch the demo here, or press Start playing; you play with a keyboard.',
        );
        expect(hint()?.textContent).not.toContain('Click it');
        /* a phone with a keyboard attached that took the focus gets the keys */
        act(() => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: { type: 'gameslate-demo:focus', focused: true },
                    origin: window.location.origin,
                    source: host.querySelector('iframe')?.contentWindow,
                }),
            );
        });
        expect(hint()?.textContent).toMatch(/W A S D/);
        unmount();
    });

    it("DEMO-31: the page says whether the keyboard is on the game, from the frame's own focus messages only", async () => {
        const { host, unmount } = await mount(200);
        const hint = () => host.querySelector('[data-testid=keyboard-hint]');
        const frameWindow = host.querySelector('iframe')?.contentWindow;
        const post = (init: MessageEventInit) =>
            act(() => {
                window.dispatchEvent(new MessageEvent('message', init));
            });
        expect(hint()?.getAttribute('data-focused')).toBe('false');
        /* before the engine runs there is nothing to click yet (#94's UI review) */
        expect(hint()?.textContent).toMatch(/^When the game starts, click it to play/);
        post({
            data: { type: 'gameslate-demo:tics', tics: 35 },
            origin: window.location.origin,
            source: frameWindow,
        });
        expect(hint()?.textContent).toContain('Click it to play');
        const on = { type: 'gameslate-demo:focus', focused: true };
        post({ data: on, origin: window.location.origin, source: window });
        post({ data: on, origin: 'https://evil.example', source: frameWindow });
        expect(hint()?.getAttribute('data-focused')).toBe('false');
        post({ data: on, origin: window.location.origin, source: frameWindow });
        expect(hint()?.getAttribute('data-focused')).toBe('true');
        expect(hint()?.textContent).toMatch(/W A S D/);
        expect(hint()?.textContent).toMatch(/click outside or press tab/i);
        expect(hint()?.textContent).toMatch(/esc for the game menu/i);
        /* DEMO-31: the keys named plainly */
        expect(hint()?.textContent).toContain(
            'arrows or W A S D to move, Ctrl to fire, Space to open doors, Shift to run',
        );
        post({
            data: { type: 'gameslate-demo:focus', focused: false },
            origin: window.location.origin,
            source: frameWindow,
        });
        expect(hint()?.getAttribute('data-focused')).toBe('false');
        unmount();
    });

    it('DEMO-32: the engine step is through at the frame\'s first report; no engine is "not in this build", a refused one failed', async () => {
        const ok = await mount(200);
        expect(loadSteps.get().engine).toBe('working');
        /* another window's report does not count */
        act(() => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: { type: 'gameslate-demo:tics', tics: 35 },
                    origin: window.location.origin,
                    source: window,
                }),
            );
        });
        expect(loadSteps.get().engine).toBe('working');
        expect(loadSteps.get().engineFiles).toBe('done');
        tic(ok.host);
        expect(loadSteps.get().engine).toBe('done');
        ok.unmount();
        loadSteps.reset();
        const absent = await mount(404);
        expect(loadSteps.get()).toMatchObject({ engineFiles: 'skipped', engine: 'skipped' });
        absent.unmount();
        loadSteps.reset();
        const refused = await mount(200, { ...PIN, jsSha256: 'b'.repeat(64) });
        expect(loadSteps.get()).toMatchObject({ engineFiles: 'failed', engine: 'failed' });
        refused.unmount();
    });

    it("DEMO-34: the engine's two files are read with their progress kept, against the sizes the build wrote, and the stage stands over the frame until the engine runs", async () => {
        const { host, unmount } = await mount(200);
        expect(downloads.get()[ENGINE_WASM_PATH]).toEqual({
            loaded: WASM.length,
            total: WASM.length,
            done: true,
            failed: false,
        });
        expect(downloads.get()[ENGINE_JS_PATH]).toMatchObject({ loaded: JS.length, done: true });
        expect(host.querySelector('[data-testid=stage-progress]')?.textContent).toContain(
            'Starting the game…',
        );
        tic(host);
        expect(host.querySelector('[data-testid=stage-progress]')).toBeNull();
        unmount();
        /* a file the build wrote no size for is a broken engine, said, not a guessed bar */
        downloads.reset();
        const unsized = await mount(200, PIN, JSON.stringify(info), { ...FILES, sizes: {} });
        expect(unsized.host.textContent).toContain(
            `The engine could not be started: the build wrote no size for ${ENGINE_WASM_PATH}`,
        );
        unsized.unmount();
    });

    it("DEMO-35: the frame's ask for the game's file is answered with its bytes, to its own window only; a file the page has not, or one that failed to download, fails the engine with why", async () => {
        const wad = new Uint8Array([7, 7, 7]).buffer;
        const files: EngineFiles = {
            ...FILES,
            gamePaths: ['game/a.wad'],
            gameFile: name =>
                name === 'a.wad'
                    ? Promise.resolve(wad)
                    : name === 'lost.wad'
                      ? Promise.reject(new Error('game/lost.wad: HTTP 404'))
                      : null,
        };
        const { host, unmount } = await mount(200, PIN, JSON.stringify(info), files);
        const frameWindow = host.querySelector('iframe')?.contentWindow;
        if (!frameWindow) throw new Error('no engine frame');
        const toFrame = vi.spyOn(frameWindow, 'postMessage');
        const ask = (name: string, source: unknown, origin = window.location.origin) =>
            act(async () => {
                window.dispatchEvent(
                    new MessageEvent('message', {
                        data: { type: 'gameslate-demo:need-file', name },
                        origin,
                        source: source as MessageEventSource,
                    }),
                );
                await new Promise(resolve => setTimeout(resolve, 0));
            });
        await ask('a.wad', window);
        await ask('a.wad', frameWindow, 'https://evil.example');
        expect(toFrame).not.toHaveBeenCalled();
        await ask('a.wad', frameWindow);
        expect(toFrame).toHaveBeenCalledWith(
            { type: 'gameslate-demo:file', name: 'a.wad', bytes: wad },
            window.location.origin,
        );
        expect(loadSteps.get().engine).toBe('working');
        await ask('other.wad', frameWindow);
        expect(loadSteps.get().engine).toBe('failed');
        expect(host.querySelector('[role=alert]')?.textContent).toBe(
            'The game could not start: the engine asked for other.wad, which this page does not have',
        );
        await ask('lost.wad', frameWindow);
        expect(host.querySelector('[role=alert]')?.textContent).toContain(
            "the game's files could not be downloaded: game/lost.wad: HTTP 404",
        );
        unmount();
    });

    it("DEMO-33: the Sound button starts off, and only it turns the game's sound on and off, by a message to the frame alone; a press on the game sends nothing", async () => {
        const { host, unmount } = await mount(200);
        const frame = host.querySelector('iframe');
        const frameWindow = frame?.contentWindow;
        if (!frame || !frameWindow) throw new Error('no engine frame');
        const asked = vi.spyOn(frameWindow, 'postMessage');
        const toPage = vi.spyOn(window, 'postMessage');
        const sound = () => host.querySelector<HTMLButtonElement>('[data-testid=sound]');
        expect(sound()?.getAttribute('aria-pressed')).toBe('false');
        expect(sound()?.textContent).toMatch(/^Sound\s*off$/);
        const crossed = () => sound()?.querySelector('svg path[d="M16 9l6 6M22 9l-6 6"]') ?? null;
        expect(crossed()).not.toBeNull();
        act(() => {
            frame.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
            frame.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        expect(asked).not.toHaveBeenCalled();
        act(() => sound()?.click());
        expect(asked).toHaveBeenCalledExactlyOnceWith(
            { type: 'gameslate-demo:sound', on: true },
            window.location.origin,
        );
        expect(sound()?.getAttribute('aria-pressed')).toBe('true');
        expect(sound()?.textContent).toMatch(/^Sound\s*on$/);
        /* the speaker is crossed out only while off */
        expect(crossed()).toBeNull();
        act(() => sound()?.click());
        expect(asked).toHaveBeenLastCalledWith(
            { type: 'gameslate-demo:sound', on: false },
            window.location.origin,
        );
        expect(sound()?.getAttribute('aria-pressed')).toBe('false');
        /* the button's name stays the same: its state is aria-pressed, not its words */
        expect(sound()?.querySelector('[aria-hidden=true].demo-sound-state')).not.toBeNull();
        expect(toPage).not.toHaveBeenCalled();
        unmount();
    });

    it("DEMO-33: a frame that loads (again) is told the button's state", async () => {
        const { host, unmount } = await mount(200);
        const frame = host.querySelector('iframe');
        const frameWindow = frame?.contentWindow;
        if (!frame || !frameWindow) throw new Error('no engine frame');
        const asked = vi.spyOn(frameWindow, 'postMessage');
        act(() => {
            frame.dispatchEvent(new Event('load'));
        });
        expect(asked).toHaveBeenLastCalledWith(
            { type: 'gameslate-demo:sound', on: false },
            window.location.origin,
        );
        unmount();
    });
});
