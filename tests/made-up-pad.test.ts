import { afterEach, describe, expect, it, vi } from 'vitest';
import { newPadState, readPads, step, unsettle } from '../packages/web/src/gamepad/padRules.js';
import { plugInPad } from '../tools/made-up-pad.mjs';

const DOWN = 13;
const A = 0;

type Pads = Parameters<typeof readPads>[0];
type Listener = () => void;

/** A page of made-up frames, read by the app's own rules as usePad reads them. */
function pageOf(frameMs: number) {
    let now = 0;
    let focused = true;
    let waiting: Listener[] = [];
    const listeners = new Map<string, Listener[]>();
    const listen = (type: string, fn: Listener) =>
        void listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    const win = {
        performance: { now: () => now },
        addEventListener: listen,
        requestAnimationFrame: (fn: Listener) => void waiting.push(fn),
    };
    const nav: { getGamepads?: () => Pads } = {};
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', { addEventListener: listen });
    vi.stubGlobal('navigator', nav);
    plugInPad();
    const pad = (win as unknown as { __pad: { press(button: number): Promise<void> } }).__pad;
    const state = newPadState(now);
    const did: string[] = [];
    const fire = (type: string) => (listeners.get(type) ?? []).forEach(fn => fn());
    const frame = async () => {
        now += frameMs;
        if (focused && nav.getGamepads)
            for (const action of step(state, now, readPads(nav.getGamepads())))
                did.push(action.kind === 'move' ? action.dir : action.kind);
        const due = waiting;
        waiting = [];
        due.forEach(fn => fn());
        await Promise.resolve();
        await Promise.resolve();
    };
    return {
        did,
        frame,
        focusWindow: () => {
            focused = true;
            fire('focus');
            unsettle(state, now);
        },
        blurWindow: () => void (focused = false),
        placeFocus: () => fire('focusin'),
        press: async (button: number) => {
            let done = false;
            const pressed = pad.press(button).then(() => void (done = true));
            for (let i = 0; i < 400 && !done; i++) await frame();
            expect(done).toBe(true);
            await pressed;
        },
    };
}

describe('the checks’ made-up controller, read by the app’s own rules', () => {
    afterEach(() => vi.unstubAllGlobals());

    it.each([16, 100, 250, 700])('one press is one move at %i ms a frame', async frameMs => {
        const page = pageOf(frameMs);
        for (let i = 0; i * frameMs < 1000; i++) await page.frame();
        await page.press(DOWN);
        await page.press(DOWN);
        await page.press(A);
        expect(page.did).toEqual(['down', 'down', 'press']);
    });

    it('a press waits for the window’s late focus, and is then taken', async () => {
        const page = pageOf(16);
        for (let i = 0; i < 100; i++) await page.frame();
        page.blurWindow();
        const pressing = page.press(A);
        for (let i = 0; i < 20; i++) await page.frame();
        expect(page.did).toEqual([]);
        page.focusWindow();
        await pressing;
        expect(page.did).toEqual(['press']);
    });

    it('a press waits out the quiet after the focus was placed', async () => {
        const page = pageOf(16);
        for (let i = 0; i < 100; i++) await page.frame();
        page.placeFocus();
        const pressing = page.press(A);
        for (let i = 0; i < 5; i++) await page.frame();
        expect(page.did).toEqual([]);
        await pressing;
        expect(page.did).toEqual(['press']);
    });
});
