import { act, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from '../panels/SettingsPage.js';
import { skipQuietTime } from '../testing/quietTime.js';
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
let refuseWake = false;

function fake(): AudioLike {
    return {
        currentTime: 0,
        destination: {},
        get state() {
            return state;
        },
        resume: () => {
            resumed += 1;
            return refuseWake ? Promise.reject(new Error('no gesture')) : Promise.resolve();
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
    refuseWake = false;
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
    const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
    useSwitchSounds(page);
    /* an answer still on its way when the test ends must not land on a torn-down page */
    useEffect(() => () => timers.current.forEach(clearTimeout), []);
    return (
        <div ref={page}>
            <button
                type="button"
                role="switch"
                aria-checked={on}
                onClick={() =>
                    timers.current.push(setTimeout(() => setOn(v => !v), props.answerMs))
                }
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

describe('STEAMENTRY-22: a switch is known by its label, not by the words that change as it works', () => {
    /* as OptionToggle draws a row: its label, a line beside it that says "Saving…" while the PC answers,
     * and (in the plugins' list) the state in words */
    function Row(props: { answerMs: number }) {
        const page = useRef<HTMLDivElement>(null);
        const [on, setOn] = useState(false);
        const [saving, setSaving] = useState(false);
        useSwitchSounds(page);
        return (
            <div ref={page}>
                <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    onClick={() => {
                        setSaving(true);
                        setTimeout(() => {
                            setOn(v => !v);
                            setSaving(false);
                        }, props.answerMs);
                    }}
                >
                    <span className="opt-row-label">Let GameSlate read this game</span>
                    <span>{saving ? 'Saving…' : ''}</span>
                    <span className="opt-word">{on ? '● On' : '○ Off'}</span>
                </button>
            </div>
        );
    }
    it('a switch whose line says "Saving…" while the PC answers is still heard, on and off', async () => {
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        act(() => root?.render(<Row answerMs={10} />));
        const sw = host.querySelector<HTMLElement>('[role="switch"]') as HTMLElement;
        heard.push([]);
        press(sw);
        await wait(40);
        press(sw);
        await wait(40);
        expect(sounds()).toEqual([[...TONES.on], [...TONES.off]]);
    });
});

describe('STEAMENTRY-22: two different switches pressed within a moment each sound (#1100)', () => {
    function Two() {
        const page = useRef<HTMLDivElement>(null);
        const [on, setOn] = useState([false, false]);
        useSwitchSounds(page);
        return (
            <div ref={page}>
                {on.map((v, i) => (
                    <button
                        key={i}
                        type="button"
                        role="switch"
                        aria-checked={v}
                        onClick={() =>
                            setTimeout(() => setOn(a => a.map((x, j) => (j === i ? !x : x))), 20)
                        }
                    >
                        <span className="opt-row-label">{i === 0 ? 'Read' : 'Follow'}</span>
                    </button>
                ))}
            </div>
        );
    }
    it('one sound for each', async () => {
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        act(() => root?.render(<Two />));
        const [a, b] = [...host.querySelectorAll<HTMLElement>('[role="switch"]')];
        heard.push([]);
        press(a as HTMLElement);
        press(b as HTMLElement);
        await wait(60);
        expect(sounds()).toEqual([[...TONES.on], [...TONES.on]]);
    });
});

describe('STEAMENTRY-22: a context a browser still holds, and one that will not wake', () => {
    it('a suspended context makes none (its notes would queue and sound together later), and is woken', () => {
        state = 'suspended';
        playSwitchSound(true, fake());
        expect(heard.flat()).toEqual([]);
        expect(resumed).toBe(1);
    });
    it('a refusal to wake is no error', async () => {
        state = 'suspended';
        refuseWake = true;
        const loose: unknown[] = [];
        const note = (r: unknown) => loose.push(r);
        process.on('unhandledRejection', note);
        playSwitchSound(true, fake());
        await wait(20);
        process.off('unhandledRejection', note);
        expect(loose).toEqual([]);
    });
});

describe('STEAMENTRY-22: Settings itself makes the sound', () => {
    const permissionGame = (readOn: boolean) => ({
        gameId: 'oot',
        title: 'Ocarina of Time',
        plugin: { id: 'soh', name: 'Ship of Harkinian' },
        status: readOn ? 'allowed' : 'blocked',
        problem: null,
        filesAgain: false,
        switches: {
            read: { on: readOn, usable: true },
            live: { on: true, usable: true },
            folders: [],
        },
    });
    it('a Permissions switch, which says "Saving…" while the PC answers, is heard when drawn off', async () => {
        let readOn = true;
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init?: RequestInit) => {
                if (!url.startsWith('/api/permissions'))
                    return Promise.resolve(new Response('{}', { status: 404 }));
                if (init?.method === 'POST') {
                    readOn = false;
                    return new Promise<Response>(done =>
                        setTimeout(
                            () =>
                                done(
                                    new Response(
                                        JSON.stringify({
                                            problem: null,
                                            games: [permissionGame(false)],
                                        }),
                                    ),
                                ),
                            30,
                        ),
                    );
                }
                return Promise.resolve(
                    new Response(
                        JSON.stringify({ problem: null, games: [permissionGame(readOn)] }),
                    ),
                );
            }),
        );
        window.location.hash = '#settings/permissions/oot';
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        act(() => root?.render(<SettingsPage {...settingsProps()} />));
        await wait(30);
        const find = () =>
            [...host.querySelectorAll<HTMLElement>('[role="switch"]')].find(x =>
                (x.textContent ?? '').includes('Let GameSlate read this game'),
            );
        const sw = find();
        expect(sw?.getAttribute('aria-checked')).toBe('true');
        /* the page put this switch in focus just now: a press straight after is a double press's (STEAMENTRY-27) */
        skipQuietTime();
        heard.push([]);
        act(() => {
            sw?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        });
        act(() => sw?.click());
        await wait(10);
        expect(heard.flat()).toEqual([]);
        await wait(80);
        expect(find()?.getAttribute('aria-checked')).toBe('false');
        expect(sounds()).toEqual([[...TONES.off]]);
        window.location.hash = '';
    });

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
