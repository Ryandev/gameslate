import { useEffect } from 'react';
import { padKeys } from './arrowFocus.js';
import { DIALOGS } from './dialogs.js';
import { newPadState, readPads, step, unsettle, type PadAction, type PadDir } from './padRules.js';

/*
 * The controller, read while the page is showing and has the focus (STEAMENTRY-03, 04). It turns a
 * pad's moves into the arrow keys, B into Escape and A into a press of the control in focus, so
 * Settings has one way to handle a key and a pad alike. Nothing is read while the page is hidden
 * or unfocused, and nothing is sent to the controller.
 */

const KEYS: Record<PadDir, string> = {
    up: 'ArrowUp',
    down: 'ArrowDown',
    left: 'ArrowLeft',
    right: 'ArrowRight',
};

function keyPress(key: string): void {
    const to = document.activeElement ?? document.body;
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    padKeys.add(ev);
    /* the answer says only whether a handler stopped the key, which nothing here needs */
    void to.dispatchEvent(ev);
}

function apply(action: PadAction): void {
    /* the ring shows after a pad's move, whatever the browser thinks of the last input (settings css) */
    document.documentElement.dataset.input = 'pad';
    if (action.kind === 'move') keyPress(KEYS[action.dir]);
    else if (action.kind === 'back') keyPress('Escape');
    else if (document.activeElement instanceof HTMLElement) document.activeElement.click();
}

/** Reads the controllers every animation frame while this is mounted. */
export function usePad(): void {
    useEffect(() => {
        if (typeof navigator.getGamepads !== 'function') return;
        const state = newPadState(performance.now());
        const settleAgain = () => unsettle(state, performance.now());
        const onShown = () => {
            if (document.visibilityState === 'visible') settleAgain();
        };
        const forget = () => {
            delete document.documentElement.dataset.input;
        };
        let question: Element | null = null;
        let frame = 0;
        const tick = () => {
            frame = requestAnimationFrame(tick);
            if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
            const now = performance.now();
            /* a question that opens settles again: the press that opened it never answers it */
            const open = document.querySelector(DIALOGS);
            if (open !== question) {
                question = open;
                if (open !== null) settleAgain();
            }
            for (const action of step(state, now, readPads(navigator.getGamepads()))) apply(action);
        };
        window.addEventListener('focus', settleAgain);
        window.addEventListener('pageshow', settleAgain);
        document.addEventListener('visibilitychange', onShown);
        window.addEventListener('pointerdown', forget);
        frame = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('focus', settleAgain);
            window.removeEventListener('pageshow', settleAgain);
            document.removeEventListener('visibilitychange', onShown);
            window.removeEventListener('pointerdown', forget);
            forget();
        };
    }, []);
}
