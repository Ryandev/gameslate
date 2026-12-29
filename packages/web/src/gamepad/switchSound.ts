import { useEffect, type RefObject } from 'react';
import { isSteamEntry } from './steamEntry.js';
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
    resume?: () => void;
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

/** Plays the sound of a switch going `on` or off; makes none if audio can't start (never throws). */
export function playSwitchSound(on: boolean, ctx: AudioLike | null = audioContext()): void {
    if (ctx === null) return;
    try {
        if (ctx.state === 'suspended') ctx.resume?.();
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

const wordsOf = (el: Element): string =>
    el.getAttribute('aria-label') ?? el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

/* each switch of the page by its words and place among those with the same words, with its state */
function switchStates(root: Element): Map<string, boolean> {
    const seen = new Map<string, number>();
    const states = new Map<string, boolean>();
    for (const el of root.querySelectorAll('[role="switch"]')) {
        const words = wordsOf(el);
        const nth = seen.get(words) ?? 0;
        seen.set(words, nth + 1);
        states.set(`${words}#${nth}`, el.getAttribute('aria-checked') === 'true');
    }
    return states;
}

/** The Steam entry's switch sounds, for the Settings page `page`. A sound is made only for a switch
 * the player pressed lately (`KEEP_MS`) by a key or a controller, that is now drawn in the other state,
 * on the same page; a state the PC changed by itself, or a page's first drawing, makes none. */
export function useSwitchSounds(page: RefObject<HTMLElement | null>): void {
    useEffect(() => {
        const root = page.current;
        if (root === null || !isSteamEntry()) return undefined;
        let before = switchStates(root);
        let hash = window.location.hash;
        let pressedAt = 0;
        /* a real key or click is what lets a browser start audio (WebKit's rule): make the context now,
         * at the first one, and not at the answer, which comes later and is no gesture */
        const unlock = () => {
            const ctx = audioContext();
            if (ctx?.state === 'suspended') ctx.resume?.();
        };
        const onPress = (ev: Event) => {
            unlock();
            if (ev instanceof KeyboardEvent && ev.key !== 'Enter' && ev.key !== ' ') return;
            if (ev.target instanceof Element && ev.target.closest('[role="switch"]') !== null)
                pressedAt = Date.now();
        };
        const watcher = new MutationObserver(() => {
            const now = switchStates(root);
            const same = hash === window.location.hash;
            hash = window.location.hash;
            const lately = Date.now() - pressedAt <= KEEP_MS;
            if (same && lately) {
                for (const [key, on] of now) {
                    const was = before.get(key);
                    if (was !== undefined && was !== on) {
                        playSwitchSound(on);
                        pressedAt = 0;
                        break;
                    }
                }
            }
            before = now;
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
