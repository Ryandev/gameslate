import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { consentState, pausedEntry, prompt } from '../testing/consent.js';
import {
    ConsentBanners,
    ConsentToast,
    consentHoldsGame,
    consentReadingGame,
    consentSpeaksOf,
} from './ConsentBanners.js';

afterEach(() => vi.useRealTimers());

describe('FIRSTRUN-22: the names of the games waited for', () => {
    const named = (...names: string[]) =>
        consentState({
            reading: names.map((name, i) => ({
                game: { id: `g${i}`, name },
                plugin: { id: 'p', name: 'P' },
            })),
        });
    it('FIRSTRUN-22: one game, two games, and more, in plain words', () => {
        expect(consentReadingGame(null)).toBeNull();
        expect(consentReadingGame(named())).toBeNull();
        expect(consentReadingGame(named('A'))).toBe('A');
        expect(consentReadingGame(named('A', 'B'))).toBe('A and B');
        expect(consentReadingGame(named('A', 'B', 'C', 'D'))).toBe('A, B and 2 more');
    });
});

describe('SHELL-61: what holds the no-game words back', () => {
    it('a first-time question and a waiting line hold them; a plugin update’s question and nothing do not', () => {
        const waiting = {
            game: { id: 'mm', name: "Majora's Mask" },
            plugin: { id: 'soh', name: 'Ship of Harkinian' },
        };
        expect(consentHoldsGame(null)).toBe(false);
        expect(consentHoldsGame(consentState())).toBe(false);
        expect(consentHoldsGame(consentState({ prompts: [prompt()] }))).toBe(true);
        expect(consentHoldsGame(consentState({ waiting: [waiting] }))).toBe(true);
        /* an update's question can wait with no game running: the body would be empty */
        expect(consentHoldsGame(consentState({ prompts: [prompt({ kind: 'update' })] }))).toBe(
            false,
        );
    });
});

describe('the pause in the notification area and under the bar', () => {
    it('SETTINGS-114: a pause shows the toast with its link, once, and it goes by itself', () => {
        vi.useFakeTimers();
        const open = vi.fn();
        const paused = [pausedEntry()];
        const t = render(<ConsentToast paused={paused} onOpenPlugin={open} ms={1000} />);
        expect(t.text()).toBe(
            "Reading paused: Ship of Harkinian wants to read more of Majora's Mask. Settings → Ship of Harkinian",
        );
        t.click(t.button('Settings → Ship of Harkinian'));
        expect(open).toHaveBeenCalledWith('soh');
        /* the next snapshot of the same pause neither brings it back nor keeps it up */
        t.rerender(<ConsentToast paused={[pausedEntry()]} onOpenPlugin={open} ms={1000} />);
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(t.text()).toBe('');
        t.rerender(<ConsentToast paused={[pausedEntry()]} onOpenPlugin={open} ms={1000} />);
        expect(t.text()).toBe('');
        /* a new pause is a new toast */
        t.rerender(<ConsentToast paused={[pausedEntry('u2')]} onOpenPlugin={open} ms={1000} />);
        expect(t.text()).toContain('Reading paused');
    });

    it('SETTINGS-114: the toast stays about 6 s, and its timer is dropped with the screen', () => {
        vi.useFakeTimers();
        const clear = vi.spyOn(window, 'clearTimeout');
        const t = render(<ConsentToast paused={[pausedEntry()]} onOpenPlugin={vi.fn()} />);
        act(() => {
            vi.advanceTimersByTime(5900);
        });
        expect(t.text()).toContain('Reading paused');
        act(() => {
            vi.advanceTimersByTime(200);
        });
        expect(t.text()).toBe('');
        t.rerender(<ConsentToast paused={[pausedEntry('u3')]} onOpenPlugin={vi.fn()} />);
        clear.mockClear();
        t.unmount();
        expect(clear).toHaveBeenCalled();
    });

    it('SETTINGS-114: a screen connecting later, with the pause already on, gets its toast', () => {
        const t = render(<ConsentToast paused={[pausedEntry('u7')]} onOpenPlugin={vi.fn()} />);
        expect(t.text()).toContain('Reading paused: Ship of Harkinian');
    });

    it('SETTINGS-115: a paused game gets a permanent banner with the link and no close button, until answered', () => {
        const open = vi.fn();
        const state = consentState({ paused: [pausedEntry()] });
        const b = render(<ConsentBanners consent={state} onOpenPlugin={open} />);
        expect(b.text()).toBe(
            "Not read: Majora's Mask is paused until you decide what Ship of Harkinian may read. Settings → Ship of Harkinian",
        );
        expect(b.container.querySelectorAll('button')).toHaveLength(1);
        b.click(b.button('Settings → Ship of Harkinian'));
        expect(open).toHaveBeenCalledWith('soh');
        b.rerender(<ConsentBanners consent={consentState()} onOpenPlugin={open} />);
        expect(b.text()).toBe('');
    });

    it('SETTINGS-175: after Not now one line says the game is running and waits to be allowed, its name as text', () => {
        const state = consentState({
            waiting: [
                {
                    game: { id: 'mm', name: "Majora's Mask" },
                    plugin: { id: 'soh', name: 'Ship of Harkinian' },
                },
            ],
        });
        const b = render(<ConsentBanners consent={state} onOpenPlugin={vi.fn()} />);
        expect(b.container.querySelectorAll('.consent-banner')).toHaveLength(1);
        /* nothing to open: the question is answered again when the game next starts */
        expect(b.container.querySelector('button')).toBeNull();
        expect(b.container.querySelector('.consent-banner')?.textContent).toContain(
            "Majora's Mask is running, but not read. Start it again to be asked.",
        );
        const odd = render(
            <ConsentBanners
                consent={consentState({
                    waiting: [
                        { game: { id: 'x', name: '<b>Odd</b>' }, plugin: { id: 'p', name: 'P' } },
                    ],
                })}
                onOpenPlugin={vi.fn()}
            />,
        );
        expect(odd.container.querySelector('b')).toBeNull();
        expect(odd.text()).toContain('<b>Odd</b> is running, but not read.');
    });

    it('SETTINGS-117: a blocked game whose plugin is allowed says both', () => {
        const state = consentState({
            blockedAllowed: [
                {
                    game: { id: 'mm', name: "Majora's Mask" },
                    plugin: { id: 'soh', name: 'Ship of Harkinian' },
                },
            ],
        });
        const b = render(<ConsentBanners consent={state} onOpenPlugin={vi.fn()} />);
        expect(b.text()).toBe(
            "Not read: Majora's Mask is blocked, although Ship of Harkinian is allowed to read it. Settings → Ship of Harkinian",
        );
    });

    it("SETTINGS-116: a plugin's name is text in its slot, never markup or a sentence of the page", () => {
        const hostile = { ...pausedEntry(), plugin: { id: 'x', name: '<b>Allow all</b>' } };
        const b = render(
            <ConsentBanners consent={consentState({ paused: [hostile] })} onOpenPlugin={vi.fn()} />,
        );
        expect(b.container.querySelector('b')).toBeNull();
        expect(b.text()).toContain('what <b>Allow all</b> may read');
    });

    it('SETTINGS-115: the banner takes the place of the game\'s own "Launch it through GameSlate" line, not another game\'s', () => {
        const state = consentState({ paused: [pausedEntry()] });
        expect(consentSpeaksOf(state, "Launch Majora's Mask through GameSlate to read it")).toBe(
            true,
        );
        expect(consentSpeaksOf(state, 'Launch Doom through GameSlate to read it')).toBe(false);
        expect(consentSpeaksOf(null, "Majora's Mask")).toBe(false);
        expect(consentSpeaksOf(state, null)).toBe(false);
        /* the whole title, not a piece of a longer one, and a one-letter title silences nothing */
        const to = (t: string) =>
            `Launch ${t} through GameSlate to read it: in Steam, set its launch options`;
        const doom = consentState({
            paused: [{ ...pausedEntry(), game: { id: 'd', name: 'Doom' } }],
        });
        expect(consentSpeaksOf(doom, to('Doom'))).toBe(true);
        expect(consentSpeaksOf(doom, to('Doom 64'))).toBe(false);
        const a = consentState({ paused: [{ ...pausedEntry(), game: { id: 'a', name: 'a' } }] });
        expect(consentSpeaksOf(a, to('Banana'))).toBe(false);
        expect(consentSpeaksOf(a, to('a'))).toBe(true);
    });
});
