import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * The engine frame's own script (tools/demo-engine/shell.js), run in a stand-in page: what it
 * starts the engine with (DEMO-30) and how it passes keys to the engine (DEMO-31).
 */
const SHELL = fs.readFileSync(
    path.resolve(import.meta.dirname, '../../../../tools/demo-engine/shell.js'),
    'utf8',
);

interface FrameModule {
    onRuntimeInitialized: () => void;
}

const calls: string[][] = [];
let sent: Array<{ type: string; code: string; keyCode: number }> = [];
let posted: unknown[] = [];

function trusted(type: string, code: string): KeyboardEvent {
    return new KeyboardEvent(type, { code, bubbles: true, cancelable: true });
}

/* a stand-in for the browser's AudioContext: what the engine's sound is connected to */
interface FakeNode {
    connectedTo: unknown[];
    connect: (to: unknown) => void;
}
class FakeAudioContext {
    readonly destination = { speakers: true };
    resume = vi.fn(() => Promise.resolve());
    createGain(): FakeNode & { gain: { value: number } } {
        const node = {
            gain: { value: 1 },
            connectedTo: [] as unknown[],
            connect: (to: unknown) => void node.connectedTo.push(to),
        };
        return node;
    }
}

/* the script is run once (it adds its listeners to the page); each test starts with nothing seen */
beforeAll(() => {
    document.body.innerHTML = '<canvas id="canvas" tabindex="0"></canvas><p id="status"></p>';
    Object.assign(window, {
        callMain: (args: string[]) => calls.push(args),
        /* the browser's own, which the script wraps before the engine makes one */
        AudioContext: FakeAudioContext,
    });
    vi.spyOn(window.parent, 'postMessage').mockImplementation(m => void posted.push(m));
    const seen = (e: KeyboardEvent) => {
        if (Reflect.get(e, 'gameslateSent') === true)
            sent.push({ type: e.type, code: e.code, keyCode: e.keyCode });
    };
    document.addEventListener('keydown', seen);
    document.addEventListener('keyup', seen);
    window.eval(SHELL);
    const m = (window as unknown as { Module: FrameModule & Record<string, unknown> }).Module;
    m._gs_tics = () => 0;
    m.onRuntimeInitialized();
});
it('DEMO-31: the engine library cannot lock the pointer: asking for it is answered with nothing, and counted for the page check', () => {
    const canvas = document.getElementById('canvas');
    if (!canvas) throw new Error('no canvas');
    const asks = Reflect.get(window, 'gameslatePointerLockAsks') as () => number;
    expect(asks()).toBe(0);
    /* a stand-in page has no lock of its own, so a function here is the shell's */
    expect(typeof canvas.requestPointerLock).toBe('function');
    expect(canvas.requestPointerLock()).toBeUndefined();
    expect(asks()).toBe(1);
});

/* the page is left: the shell's own timers stop, and the file's environment goes with none running */
afterAll(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
});

beforeEach(() => {
    sent = [];
    posted = [];
    vi.useFakeTimers();
});
afterEach(() => {
    /* nothing held or focused carries over to the next row */
    window.dispatchEvent(new Event('blur'));
    vi.useRealTimers();
});

describe("the engine frame's script", () => {
    it('DEMO-30: the engine starts on its title screen, not in a level', () => {
        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain('freedoom1.wad');
        expect(calls[0]).not.toContain('-warp');
        expect(calls[0]).not.toContain('-skill');
    });

    it('DEMO-32: an engine that stops tells its page (only that it stopped), and says why in the frame', () => {
        const onerror = Reflect.get(window, 'onerror') as (message: string) => void;
        onerror('RuntimeError: unreachable');
        expect(posted.at(-1)).toEqual({ type: 'gameslate-demo:stopped' });
        expect(document.getElementById('status')?.textContent).toBe(
            'The engine stopped: RuntimeError: unreachable',
        );
    });

    it('DEMO-31: the engine is started with its mouse off (keyboard only), so it reads no mouse and never locks the pointer', () => {
        expect(calls[0]).toContain('-nomouse');
    });

    it("DEMO-35: the engine waits for the game's file from its own page, asks for it by name, and takes it only from there and only as bytes", () => {
        const m = Reflect.get(window, 'Module') as {
            preRun: Array<() => void>;
            addRunDependency?: (id: string) => void;
            removeRunDependency?: (id: string) => void;
            FS?: { writeFile: (name: string, bytes: Uint8Array) => void };
        };
        const deps: string[] = [];
        const written: Array<[string, number[]]> = [];
        m.addRunDependency = id => void deps.push(`+${id}`);
        m.removeRunDependency = id => void deps.push(`-${id}`);
        m.FS = { writeFile: (name, bytes) => void written.push([name, [...bytes]]) };
        m.preRun[0]?.();
        expect(deps).toEqual(['+iwad']);
        expect(posted).toEqual([{ type: 'gameslate-demo:need-file', name: 'freedoom1.wad' }]);
        const give = (data: unknown, source: unknown, origin: string) =>
            window.dispatchEvent(
                new MessageEvent('message', {
                    data,
                    source: source as MessageEventSource,
                    origin,
                }),
            );
        const file = (name: string) => ({
            type: 'gameslate-demo:file',
            name,
            bytes: new Uint8Array([1, 2]).buffer,
        });
        give(file('freedoom1.wad'), {}, window.location.origin);
        give(file('freedoom1.wad'), window.parent, 'https://evil.example');
        give(file('other.wad'), window.parent, window.location.origin);
        expect(written).toEqual([]);
        give(file('freedoom1.wad'), window.parent, window.location.origin);
        expect(written).toEqual([['freedoom1.wad', [1, 2]]]);
        expect(deps).toEqual(['+iwad', '-iwad']);
        /* taken once: a second answer is not written over the first */
        give(file('freedoom1.wad'), window.parent, window.location.origin);
        expect(written).toHaveLength(1);
        /* a file that is not bytes stops the engine, and says so */
        m.preRun[0]?.();
        give(
            { type: 'gameslate-demo:file', name: 'freedoom1.wad', bytes: 'AAAA' },
            window.parent,
            window.location.origin,
        );
        expect(written).toHaveLength(1);
        expect(posted.at(-1)).toEqual({ type: 'gameslate-demo:stopped' });
    });

    it("DEMO-33: every sound context the engine makes plays through a gate that starts shut; only its own page's message opens and shuts it, and a press or a key on the game does not", () => {
        const Made = Reflect.get(window, 'AudioContext') as new () => {
            destination: { gain?: { value: number }; connectedTo?: unknown[] };
            resume: () => Promise<void>;
        };
        expect(Made).not.toBe(FakeAudioContext);
        const ctx = new Made();
        const gate = ctx.destination;
        expect(gate.connectedTo).toEqual([{ speakers: true }]);
        expect(gate.gain?.value).toBe(0);
        /* what the engine's SDL does on a gesture: resume the context. Still silent. */
        document.getElementById('canvas')?.dispatchEvent(new MouseEvent('mousedown'));
        document.dispatchEvent(trusted('keydown', 'Enter'));
        void ctx.resume();
        expect(gate.gain?.value).toBe(0);
        const ask = (on: unknown, source: unknown, origin: string) =>
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: { type: 'gameslate-demo:sound', on },
                    source: source as MessageEventSource,
                    origin,
                }),
            );
        ask(true, {}, window.location.origin);
        ask(true, window.parent, 'https://evil.example');
        ask('yes', window.parent, window.location.origin);
        expect(gate.gain?.value).toBe(0);
        ask(true, window.parent, window.location.origin);
        expect(gate.gain?.value).toBe(1);
        /* a context made later starts as the page last said */
        expect(new Made().destination.gain?.value).toBe(1);
        ask(false, window.parent, window.location.origin);
        expect(gate.gain?.value).toBe(0);
    });

    it('DEMO-30: only its own page can ask it to start, and then it walks the menu: Enter pressed and let go four times, 350 ms apart', () => {
        const ask = (source: unknown, origin: string) =>
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: { type: 'gameslate-demo:start' },
                    source: source as MessageEventSource,
                    origin,
                }),
            );
        ask({}, window.location.origin);
        ask(window.parent, 'https://evil.example');
        vi.advanceTimersByTime(3000);
        expect(sent).toEqual([]);
        ask(window.parent, window.location.origin);
        const log = () => sent.map(s => (s.type[3] === 'd' ? 'down' : 'up')).join(' ');
        vi.advanceTimersByTime(349);
        expect(log()).toBe('');
        vi.advanceTimersByTime(1);
        expect(log()).toBe('down');
        vi.advanceTimersByTime(59);
        expect(log()).toBe('down');
        vi.advanceTimersByTime(1);
        expect(log()).toBe('down up');
        vi.advanceTimersByTime(1400 - 410);
        expect(log()).toBe('down up down up down up down');
        vi.advanceTimersByTime(60);
        expect(log()).toBe('down up down up down up down up');
        vi.advanceTimersByTime(3000);
        expect(log()).toBe('down up down up down up down up');
        expect(new Set(sent.map(s => s.code))).toEqual(new Set(['Enter']));
    });

    it.each([
        ['KeyW', 'ArrowUp', 38],
        ['KeyS', 'ArrowDown', 40],
        ['KeyA', 'Comma', 188],
        ['KeyD', 'Period', 190],
        ['KeyE', 'Space', 32],
        ['Space', 'ControlLeft', 17],
    ])(
        'DEMO-31: %s is passed to the engine as %s, and its release lets go',
        (from, to, keyCode) => {
            const down = trusted('keydown', from);
            document.dispatchEvent(down);
            expect(down.defaultPrevented).toBe(true);
            document.dispatchEvent(trusted('keydown', from));
            document.dispatchEvent(trusted('keyup', from));
            expect(sent).toEqual([
                { type: 'keydown', code: to, keyCode },
                { type: 'keyup', code: to, keyCode },
            ]);
        },
    );

    it("DEMO-31: the keys the engine reads itself are left to it (kept from scrolling the page), and the script's own keys are not translated again", () => {
        for (const code of ['ArrowUp', 'Digit3', 'ShiftLeft', 'Escape']) {
            const e = trusted('keydown', code);
            document.dispatchEvent(e);
            expect(e.defaultPrevented).toBe(true);
        }
        expect(sent).toEqual([]);
        /* the engine's own press of what W became does not come back round as W */
        const own = new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true });
        Object.defineProperty(own, 'gameslateSent', { value: true });
        document.dispatchEvent(own);
        expect(sent.map(s => s.code)).toEqual(['KeyW']);
    });

    it('DEMO-31: giving the keyboard back lets go of every held key and tells the page', () => {
        document.dispatchEvent(trusted('keydown', 'KeyW'));
        window.dispatchEvent(new Event('blur'));
        expect(sent.map(s => `${s.type} ${s.code}`)).toEqual(['keydown ArrowUp', 'keyup ArrowUp']);
        expect(posted.at(-1)).toEqual({ type: 'gameslate-demo:focus', focused: false });
        window.dispatchEvent(new Event('focus'));
        expect(posted.at(-1)).toEqual({ type: 'gameslate-demo:focus', focused: true });
    });

    it('DEMO-31: the raw W, S, A, D, E, Space and Ctrl never reach the engine (only what they stand for does)', () => {
        const raw: string[] = [];
        const spy = (e: KeyboardEvent) => {
            if (Reflect.get(e, 'gameslateSent') !== true) raw.push(e.code);
        };
        /* added after the script's own capture listener on window: it must have stopped them */
        document.addEventListener('keydown', spy);
        for (const code of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyE', 'Space', 'ControlLeft'])
            document.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
        document.removeEventListener('keydown', spy);
        expect(raw).toEqual([]);
    });

    it('DEMO-31: Tab leaves the game: the engine does not get it and the browser is not stopped from moving the focus', () => {
        const raw: string[] = [];
        const spy = (e: KeyboardEvent) => void raw.push(e.code);
        document.addEventListener('keydown', spy);
        const tab = new KeyboardEvent('keydown', { code: 'Tab', bubbles: true, cancelable: true });
        document.dispatchEvent(tab);
        document.removeEventListener('keydown', spy);
        expect(tab.defaultPrevented).toBe(false);
        expect(raw).toEqual([]);
    });

    it('DEMO-31: Esc goes to the engine (its menu) and does not give the keyboard back', () => {
        const esc = new KeyboardEvent('keydown', {
            code: 'Escape',
            bubbles: true,
            cancelable: true,
        });
        document.dispatchEvent(esc);
        expect(posted).toEqual([]);
    });

    it('DEMO-31: a press on the game takes its focus', () => {
        const canvas = document.getElementById('canvas');
        canvas?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        expect(document.activeElement).toBe(canvas);
    });

    it('DEMO-31: W held with the real Up arrow: letting go of W does not let go of the arrow', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp', bubbles: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
        document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }));
        expect(sent.filter(s => s.type === 'keyup')).toEqual([]);
        document.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowUp', bubbles: true }));
    });
});

describe("the engine frame's timers", () => {
    it("DEMO-47: leaving the page stops the shell's timers, and a page kept whole for the back button keeps them", () => {
        vi.useRealTimers();
        const cleared = vi.spyOn(globalThis, 'clearInterval');
        try {
            window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
            expect(cleared).not.toHaveBeenCalled();
            window.dispatchEvent(new PageTransitionEvent('pagehide'));
            /* the tic count's and the focus check's */
            expect(cleared).toHaveBeenCalledTimes(2);
        } finally {
            cleared.mockRestore();
        }
    });
});
