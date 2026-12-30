import { useEffect, type RefObject } from 'react';
import { isSteamEntry } from './steamEntry.js';
import { labelOf } from './controlLabel.js';
import { KEEP_MS } from './keptFocus.js';

/*
 * A short, quiet sound when a switch goes on, and a different one when it goes off (STEAMENTRY-22), for the
 * Steam entry only: made in the page with WebAudio (no sound file), and played when the switch is
 * drawn in its new state, which is the PC's answer (the pages draw a switch from what the PC says,
 * never from the press), not when it is pressed. A phone and an ordinary browser never make one.
 */

/** The notes of each sound, in Hz: two rising for on, two falling for off. */
export const TONES = { on: [660, 990], off: [494, 330] } as const;
const NOTE_S = 0.07;
const LEVEL = 0.05;

/** The slice of an AudioContext used here, so a test can give a fake one (every test of sound runs
 * muted: nothing real is ever made). */
export interface AudioLike {
    currentTime: number;
    destination: unknown;
    state?: string;
    resume?: () => Promise<void> | void;
    createOscillator: () => {
        frequency: { value: number };
        type: string;
        connect: (to: unknown) => void;
        start: (at: number) => void;
        stop: (at: number) => void;
    };
    createGain: () => {
        gain: {
            setValueAtTime: (v: number, at: number) => void;
            linearRampToValueAtTime: (v: number, at: number) => void;
        };
        connect: (to: unknown) => void;
    };
}

let context: AudioLike | null = null;

const isAudio = (x: unknown): x is AudioLike =>
    typeof x === 'object' &&
    x !== null &&
    'createOscillator' in x &&
    typeof x.createOscillator === 'function' &&
    'createGain' in x &&
    typeof x.createGain === 'function';

/** The page's one audio context, made at first need; none where the browser has no WebAudio. */
export function audioContext(): AudioLike | null {
    if (context !== null) return context;
    const Make: unknown = Reflect.get(window, 'AudioContext');
    if (typeof Make !== 'function') return null;
    try {
        const made: unknown = Reflect.construct(Make, []);
        context = isAudio(made) ? made : null;
    } catch {
        /* Recovered: a browser that refuses an audio context just makes no sound */
        context = null;
    }
    return context;
}

/** Forgets the context (a test's own fake is put in its place). */
export const forgetAudio = (): void => {
    context = null;
};

/* wakes a context a browser holds until a gesture; a refusal is no sound, not an error */
function wake(ctx: AudioLike): void {
    try {
        const woken = ctx.resume?.();
        if (woken instanceof Promise) {
            /* Reported: a context that can't wake stays suspended and plays nothing (checked at each play) */
            woken.catch(() => undefined).finally(() => undefined);
        }
    } catch {
        /* Recovered: a context that can't wake plays nothing */
    }
}

/** Plays the sound of a switch going `on` or off; makes none if audio can't start (never throws). A
 * context still held (suspended) makes none either: its notes would queue and sound together later. */
export function playSwitchSound(on: boolean, ctx: AudioLike | null = audioContext()): void {
    if (ctx === null) return;
    try {
        if (ctx.state !== undefined && ctx.state !== 'running') {
            wake(ctx);
            return;
        }
        const notes = on ? TONES.on : TONES.off;
        notes.forEach((hz, i) => {
            const at = ctx.currentTime + i * NOTE_S;
            const osc = ctx.createOscillator();
            const env = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = hz;
            env.gain.setValueAtTime(0, at);
            env.gain.linearRampToValueAtTime(LEVEL, at + 0.01);
            env.gain.linearRampToValueAtTime(0, at + NOTE_S);
            osc.connect(env);
            env.connect(ctx.destination);
            osc.start(at);
            osc.stop(at + NOTE_S + 0.01);
        });
    } catch {
        /* Recovered: a sound that can't play is no sound; the switch itself has already changed */
    }
}

/* each switch of the page by its label and its place among those of the same label, with its state */
function switchStates(root: Element): Map<string, boolean> {
    const seen = new Map<string, number>();
    const states = new Map<string, boolean>();
    for (const el of root.querySelectorAll('[role="switch"]')) {
        const words = labelOf(el);
        const nth = seen.get(words) ?? 0;
        seen.set(words, nth + 1);
        states.set(`${words}#${nth}`, el.getAttribute('aria-checked') === 'true');
    }
    return states;
}

/* the key of one switch, as `switchStates` gives it */
function keyOf(root: Element, el: Element): string | null {
    const words = labelOf(el);
    const same = [...root.querySelectorAll('[role="switch"]')].filter(s => labelOf(s) === words);
    const nth = same.indexOf(el);
    return nth < 0 ? null : `${words}#${nth}`;
}

/** The Steam entry's switch sounds, for the Settings page `page`. The switch the player pressed (by a
 * key, a controller or a touch) is followed by its label and place, so its words changing while the PC
 * answers ("Saving…") or a redraw replacing it does not lose it; when it is next drawn in the other
 * state, on the same page and lately, it sounds once. A state the PC changed by itself, or a page's first
 * drawing, makes none. */
export function useSwitchSounds(page: RefObject<HTMLElement | null>): void {
    useEffect(() => {
        const root = page.current;
        if (root === null || !isSteamEntry()) return undefined;
        /* every switch pressed lately, each by its key: two pressed within a moment each sound */
        const pressed = new Map<string, { state: boolean; at: number; hash: string }>();
        /* a real key or click is what lets a browser start audio (WebKit's rule): make the context now,
         * at the first one, and not at the answer, which comes later and is no gesture */
        const unlock = () => {
            const ctx = audioContext();
            if (ctx !== null && ctx.state !== undefined && ctx.state !== 'running') wake(ctx);
        };
        const onPress = (ev: Event) => {
            unlock();
            if (ev instanceof KeyboardEvent && ev.key !== 'Enter' && ev.key !== ' ') return;
            const el = ev.target instanceof Element ? ev.target.closest('[role="switch"]') : null;
            const key = el === null ? null : keyOf(root, el);
            if (el === null || key === null) return;
            pressed.set(key, {
                state: el.getAttribute('aria-checked') === 'true',
                at: Date.now(),
                hash: window.location.hash,
            });
        };
        const watcher = new MutationObserver(() => {
            if (pressed.size === 0) return;
            const now = switchStates(root);
            for (const [key, was] of pressed) {
                if (Date.now() - was.at > KEEP_MS || was.hash !== window.location.hash) {
                    pressed.delete(key);
                    continue;
                }
                const state = now.get(key);
                if (state === undefined || state === was.state) continue;
                playSwitchSound(state);
                pressed.delete(key);
            }
        });
        watcher.observe(root, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['aria-checked'],
        });
        window.addEventListener('keydown', onPress, true);
        window.addEventListener('pointerdown', unlock, true);
        root.addEventListener('click', onPress, true);
        return () => {
            watcher.disconnect();
            window.removeEventListener('keydown', onPress, true);
            window.removeEventListener('pointerdown', unlock, true);
            root.removeEventListener('click', onPress, true);
        };
    }, [page]);
}
