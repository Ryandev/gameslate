import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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

/* the script is run once (it adds its listeners to the page); each test starts with nothing seen */
beforeAll(() => {
    document.body.innerHTML = '<canvas id="canvas" tabindex="0"></canvas><p id="status"></p>';
    Object.assign(window, {
        callMain: (args: string[]) => calls.push(args),
        fetch: () => new Promise(() => undefined),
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
beforeEach(() => {
    sent = [];
    posted = [];
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

describe("the engine frame's script", () => {
    it('DEMO-30: the engine starts on its title screen, not in a level', () => {
        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain('freedoom1.wad');
        expect(calls[0]).not.toContain('-warp');
        expect(calls[0]).not.toContain('-skill');
    });

    it('DEMO-30: only its own page can ask it to start, and then it walks the menu with Enter', () => {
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
        vi.advanceTimersByTime(3000);
        expect(sent.filter(s => s.type === 'keydown').map(s => s.code)).toEqual([
            'Enter',
            'Enter',
            'Enter',
            'Enter',
        ]);
    });

    it.each([
        ['KeyW', 'ArrowUp', 38],
        ['KeyS', 'ArrowDown', 40],
        ['KeyA', 'Comma', 188],
        ['KeyD', 'Period', 190],
        ['KeyE', 'Space', 32],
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
        for (const code of ['ArrowUp', 'ControlLeft', 'Space', 'Digit3', 'ShiftLeft', 'Escape']) {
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
});
