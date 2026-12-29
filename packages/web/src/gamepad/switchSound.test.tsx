import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from '../panels/SettingsPage.js';
import { settingsProps } from '../testing/settingsProps.js';
import {
    forgetAudio,
    playSwitchSound,
    TONES,
    useSwitchSounds,
    type AudioLike,
} from './switchSound.js';

/* STEAMENTRY-22 (#1088): the switch sounds. EVERY test here runs muted: the context is a fake that
 * records what it was asked for and makes none; no real AudioContext is ever made. */

const heard: number[][] = [];
let made = 0;
let resumed = 0;
let state = 'running';

function fake(): AudioLike {
    return {
        currentTime: 0,
        destination: {},
        get state() {
            return state;
        },
        resume: () => {
            resumed += 1;
        },
        createOscillator: () => {
            const note = { frequency: { value: 0 } };
            return {
                frequency: note.frequency,
                type: 'sine',
                connect: () => undefined,
                start: () => {
                    heard.at(-1)?.push(note.frequency.value);
                },
                stop: () => undefined,
            };
        },
        createGain: () => ({
            gain: { setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined },
            connect: () => undefined,
        }),
    };
}

class FakeAudioContext {
    constructor() {
        made += 1;
        return Object.assign(fake(), {});
    }
}

let root: Root | null = null;
const wait = (ms: number) =>
    act(async () => {
        await new Promise(resolve => setTimeout(resolve, ms));
    });

beforeEach(() => {
    heard.length = 0;
    made = 0;
    resumed = 0;
    state = 'running';
    forgetAudio();
    window.history.replaceState(null, '', '/?steam');
    vi.stubGlobal('AudioContext', FakeAudioContext);
    window.dispatchEvent(new Event('pointerdown'));
});
afterEach(() => {
    if (root !== null) act(() => root?.unmount());
    root = null;
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    forgetAudio();
    window.history.replaceState(null, '', '/');
});

/* every note the fake is asked to start, in order, grouped by the sound it belongs to */
const sounds = (): number[][] => {
    const all = heard.flat();
    const out: number[][] = [];
    for (let i = 0; i < all.length; i += 2) out.push(all.slice(i, i + 2));
    return out;
};

/* a page whose switch is drawn from an "answer" that arrives later, as the PC's does */
function Page(props: { answerMs: number }) {
    const page = useRef<HTMLDivElement>(null);
    const [on, setOn] = useState(false);
    useSwitchSounds(page);
    return (
        <div ref={page}>
            <button
                type="button"
                role="switch"
                aria-checked={on}
                onClick={() => setTimeout(() => setOn(v => !v), props.answerMs)}
            >
                Allow
            </button>
        </div>
    );
}

function mount(answerMs = 20) {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(<Page answerMs={answerMs} />));
    return host.querySelector<HTMLElement>('[role="switch"]') as HTMLElement;
}

const press = (el: HTMLElement) => {
    act(() => {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    act(() => el.click());
};

describe('STEAMENTRY-22: the switch sounds are made in the page, only in the Steam entry', () => {
    it('the two sounds differ: two notes rising for on, two falling for off', () => {
        expect(TONES.on[1]).toBeGreaterThan(TONES.on[0]);
        expect(TONES.off[1]).toBeLessThan(TONES.off[0]);
        expect(TONES.on).not.toEqual(TONES.off);
    });

    it('plays the notes of each sound, quietly, on a context it is given', () => {
        heard.push([]);
        playSwitchSound(true, fake());
        heard.push([]);
        playSwitchSound(false, fake());
        expect(heard).toEqual([[...TONES.on], [...TONES.off]]);
    });

    it('makes none, and does not throw, where the browser has no audio or refuses it', () => {
        vi.unstubAllGlobals();
        forgetAudio();
        expect(() => playSwitchSound(true)).not.toThrow();
        const broken: AudioLike = {
            ...fake(),
            createOscillator: () => {
                throw new Error('refused');
            },
        };
        expect(() => playSwitchSound(true, broken)).not.toThrow();
    });

    it('a switch the player pressed, drawn on after the PC answers: the on sound, once, after the press', async () => {
        const sw = mount(30);
        heard.push([]);
        press(sw);
        expect(heard.flat()).toEqual([]);
        await wait(60);
        expect(sounds()).toEqual([[...TONES.on]]);
        expect(made).toBe(1);
    });

    it('then pressed again, off: the other sound', async () => {
        const sw = mount(10);
        heard.push([]);
        press(sw);
        await wait(40);
        press(sw);
        await wait(40);
        expect(sounds()).toEqual([[...TONES.on], [...TONES.off]]);
    });

    it('nothing is played on the press itself: the answer has not come', async () => {
        const sw = mount(500);
        heard.push([]);
        press(sw);
        await wait(30);
        expect(heard.flat()).toEqual([]);
    });

    it('a switch the PC changed by itself, with no press, makes none', async () => {
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        function Self() {
            const page = useRef<HTMLDivElement>(null);
            const [on, setOn] = useState(false);
            useSwitchSounds(page);
            return (
                <div ref={page}>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        onClick={() => setOn(true)}
                    >
                        Allow
                    </button>
                    <i data-flip onClick={() => setOn(v => !v)} />
                </div>
            );
        }
        act(() => root?.render(<Self />));
        heard.push([]);
        act(() => host.querySelector<HTMLElement>('[data-flip]')?.click());
        await wait(30);
        expect(heard.flat()).toEqual([]);
    });

    it('a browser that wants a gesture first: the context is made, and woken, at the first key or click', () => {
        state = 'suspended';
        mount();
        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        });
        expect(made).toBe(1);
        expect(resumed).toBeGreaterThan(0);
    });

    it('in an ordinary browser (no ?steam) none is made at all, however a switch is pressed', async () => {
        window.history.replaceState(null, '', '/');
        const sw = mount(10);
        heard.push([]);
        press(sw);
        await wait(40);
        expect(sw.getAttribute('aria-checked')).toBe('true');
        expect(heard.flat()).toEqual([]);
        expect(made).toBe(0);
    });
});

describe('STEAMENTRY-22: Settings itself makes the sound', () => {
    it('the Keep the screen awake switch, pressed and then drawn on, is heard once in the Steam entry', async () => {
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        act(() => root?.render(<SettingsPage {...settingsProps()} />));
        await wait(10);
        const sw = [...host.querySelectorAll<HTMLElement>('[role="switch"]')].find(x =>
            (x.textContent ?? '').includes('Keep the screen awake'),
        );
        expect(sw).toBeDefined();
        heard.push([]);
        act(() => {
            sw?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        });
        act(() => sw?.click());
        /* the page draws it on, as its owner does once it holds the lock */
        act(() => sw?.setAttribute('aria-checked', 'true'));
        await wait(20);
        expect(sounds()).toEqual([[...TONES.on]]);
    });
});
