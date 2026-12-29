import { act, useLayoutEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QUIET_MS } from '../hooks/useQuietAfter.js';
import { render } from '../testing/render.js';
import { spoilerPrefsFromSaved, type SpoilerPrefs } from '../spoilers/spoiler-prefs.js';
import { SpoilerFirstOpen, SpoilerQuestion } from './SpoilerFirstOpen.js';

/* the pop-up itself goes when render.ts unmounts its root */
const appRoots: HTMLElement[] = [];
afterEach(() => {
    for (const el of appRoots.splice(0)) el.remove();
    vi.useRealTimers();
});

/* Continue is held for the quiet time (FIRSTRUN-101): the clock is the test's */
const pastQuiet = () =>
    act(() => {
        vi.advanceTimersByTime(QUIET_MS + 1);
    });

/* The app as App.tsx draws it around the question: a page in a tab, the question rendered from
 * inside it here on purpose, to show the pop-up is drawn over the whole app wherever it's asked
 * from. `saved` holds what the device saved. */
function openGame(start: SpoilerPrefs = spoilerPrefsFromSaved(null, null, null)) {
    const saved = { current: start };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    function Harness({ gameId = 'g' }: { gameId?: string }) {
        const [prefs, setPrefs] = useState(start);
        return (
            <div className="fm-shell">
                <main className="fm-main">
                    <div className="map-viewport" />
                    <SpoilerQuestion
                        spoilers={prefs}
                        gameId={gameId}
                        packLoaded
                        titleOf={id => `Game ${id}`}
                        onUpdate={change =>
                            setPrefs(prev => {
                                saved.current = change(prev);
                                return saved.current;
                            })
                        }
                    />
                </main>
            </div>
        );
    }
    /* the app's root, in <body> beside where the pop-up goes, as main.tsx mounts it */
    const appRoot = document.createElement('div');
    document.body.append(appRoot);
    appRoots.push(appRoot);
    const r = render(<Harness />);
    const switchTo = (gameId: string) => r.rerender(<Harness gameId={gameId} />);
    return { r, saved, appRoot, switchTo };
}

const dialogs = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];
const theDialog = () => {
    const [d] = dialogs();
    if (!d || dialogs().length !== 1) throw new Error(`${dialogs().length} dialogs`);
    return d;
};
const radios = () => [...theDialog().querySelectorAll<HTMLInputElement>('input[type="radio"]')];
const continueButton = () => {
    const b = [...theDialog().querySelectorAll('button')].find(x => x.textContent === 'Continue');
    if (!b) throw new Error('no Continue');
    return b;
};
const press = (key: string, shiftKey = false) => {
    const target = document.activeElement ?? document.body;
    const ev = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
    act(() => {
        target.dispatchEvent(ev);
    });
    return ev;
};

describe('SPOILERS-03: the first-open pop-up', () => {
    it('SPOILERS-82: asks once, over the whole app, with a title, three radio rows and level 2 chosen', () => {
        const { r } = openGame();
        const dialog = theDialog();
        expect(dialog.getAttribute('aria-modal')).toBe('true');
        const title = document.getElementById(dialog.getAttribute('aria-labelledby') ?? '');
        expect(title?.textContent).toBe('Spoilers in Game g');
        /* drawn on <body>, over everything: not inside the page or its tab */
        const backdrop = dialog.parentElement;
        expect(backdrop?.classList.contains('settings-backdrop')).toBe(true);
        expect(backdrop?.parentElement).toBe(document.body);
        expect(r.container.contains(dialog)).toBe(false);
        expect(dialog.closest('.fm-main, .fm-shell')).toBeNull();
        /* no dropdown: one radio row per level, named and described as the spec words them */
        expect(dialog.querySelector('select')).toBeNull();
        expect(
            [...dialog.querySelectorAll('.choice-row')].map(row => [
                row.querySelector('input')?.value,
                row.querySelector('.choice-row-name')?.textContent,
                row.querySelector('.choice-row-desc')?.textContent,
            ]),
        ).toEqual([
            [
                'found',
                'Only what I’ve found',
                'Only what you’ve found or reached is named. The rest stays out of sight.',
            ],
            ['left', 'Where to go next', 'Shows where to go next. How to do it is one tap away.'],
            ['all', 'Everything', 'Everything the guide knows, ahead or not.'],
        ]);
        expect(radios().map(x => x.checked)).toEqual([false, true, false]);
        expect(continueButton()).toBeDefined();
        expect(r.button('Done')).toBeUndefined();
    });

    it('Continue saves the level chosen, by tapping anywhere on its row, and never asks again', () => {
        const { r, saved } = openGame();
        const row = theDialog().querySelectorAll<HTMLElement>('.choice-row')[2];
        r.click(row?.querySelector<HTMLElement>('.choice-row-desc') ?? undefined);
        expect(radios().map(x => x.checked)).toEqual([false, false, true]);
        /* nothing saved before Continue */
        expect(saved.current.games).toEqual({});
        pastQuiet();
        r.click(continueButton());
        expect(saved.current.games['g']?.level).toBe('all');
        expect(dialogs()).toEqual([]);
        /* the device remembers: opening the game again asks nothing */
        r.unmount();
        openGame(saved.current);
        expect(dialogs()).toEqual([]);
    });

    it('Continue untouched saves level 2', () => {
        const { r, saved } = openGame();
        pastQuiet();
        r.click(continueButton());
        expect(saved.current.games['g']?.level).toBe('left');
    });

    it('needs an answer: a tap outside and Escape leave it up and save nothing', () => {
        const { saved } = openGame();
        const backdrop = theDialog().parentElement;
        if (!backdrop) throw new Error('no backdrop');
        const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        act(() => {
            backdrop.dispatchEvent(down);
        });
        act(() => backdrop.click());
        /* the tap doesn't take the focus out of the pop-up */
        expect(down.defaultPrevented).toBe(true);
        let heardEscape = 0;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') heardEscape++;
        };
        window.addEventListener('keydown', onKey);
        try {
            /* in the pop-up, and on <body>, where a tap on its text leaves the focus */
            press('Escape');
            act(() => theDialog().blur());
            expect(document.activeElement).toBe(document.body);
            press('Escape');
        } finally {
            window.removeEventListener('keydown', onKey);
        }
        /* a page behind it (Settings, a sheet) doesn't hear it either */
        expect(heardEscape).toBe(0);
        expect(dialogs()).toHaveLength(1);
        expect(saved.current.games).toEqual({});
    });

    it('takes the focus and holds it: Tab goes round the level and Continue; the app behind is inert', () => {
        const { r, appRoot } = openGame();
        pastQuiet();
        const chosen = radios()[1];
        /* the pop-up itself, so no focus ring sits on the chosen row before a key is pressed */
        expect(document.activeElement).toBe(theDialog());
        expect(press('Tab', true).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(continueButton());
        expect(appRoot.hasAttribute('inert')).toBe(true);
        expect(theDialog().closest('[inert]')).toBeNull();
        act(() => continueButton().focus());
        expect(press('Tab').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(chosen);
        expect(press('Tab', true).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(continueButton());
        pastQuiet();
        r.click(continueButton());
        expect(appRoot.hasAttribute('inert')).toBe(false);
    });

    it('has the focus and the app inert as it is drawn, before the browser paints it', () => {
        /* a passive effect runs after the paint: on a loaded iPad check the pop-up showed for 75 ms
         * with the focus on <body> and the app behind still live. Layout effects run in the
         * commit, the pop-up's before this later sibling's, so the probe sees what the first
         * frame shows. */
        const seen: { focused: boolean; appInert: boolean }[] = [];
        function Probe() {
            useLayoutEffect(() => {
                seen.push({
                    focused: theDialog().contains(document.activeElement),
                    appInert: appRoot.hasAttribute('inert'),
                });
            }, []);
            return null;
        }
        const appRoot = document.createElement('div');
        document.body.append(appRoot);
        appRoots.push(appRoot);
        render(
            <>
                <SpoilerFirstOpen gameTitle="Game g" level="left" onContinue={() => undefined} />
                <Probe />
            </>,
        );
        expect(seen).toEqual([{ focused: true, appInert: true }]);
    });

    it('SPOILERS-04: starts at the level the old switches give, and Continue untouched saves it', () => {
        const { r, saved } = openGame(
            spoilerPrefsFromSaved(null, { hideNotFound: false }, { hideNotReached: false }),
        );
        expect(radios().map(x => x.checked)).toEqual([false, false, true]);
        pastQuiet();
        r.click(continueButton());
        expect(saved.current.games['g']?.level).toBe('all');
    });

    it("another game opened while it's up asks afresh, for that game, and frees the app after", () => {
        const { r, saved, appRoot, switchTo } = openGame();
        r.click(theDialog().querySelectorAll<HTMLElement>('.choice-row')[0]);
        switchTo('h');
        expect(
            document.getElementById(theDialog().getAttribute('aria-labelledby') ?? '')?.textContent,
        ).toBe('Spoilers in Game h');
        /* g's unsaved pick doesn't carry over */
        expect(radios().map(x => x.checked)).toEqual([false, true, false]);
        pastQuiet();
        r.click(continueButton());
        expect(saved.current.games).toEqual({ h: { level: 'left', reveals: [] } });
        expect(dialogs()).toHaveLength(0);
        expect(appRoot.hasAttribute('inert')).toBe(false);
    });

    it('FIRSTRUN-101: Continue takes no tap for the quiet time, while the rows take one at once', () => {
        const { r, saved } = openGame();
        expect(continueButton().disabled).toBe(true);
        r.click(continueButton());
        expect(dialogs()).toHaveLength(1);
        expect(saved.current.games).toEqual({});
        r.click(theDialog().querySelectorAll<HTMLElement>('.choice-row')[2]);
        expect(radios().map(x => x.checked)).toEqual([false, false, true]);
        act(() => {
            vi.advanceTimersByTime(QUIET_MS - 1);
        });
        expect(continueButton().disabled).toBe(true);
        act(() => {
            vi.advanceTimersByTime(2);
        });
        expect(continueButton().disabled).toBe(false);
        r.click(continueButton());
        expect(saved.current.games['g']?.level).toBe('all');
    });

    it("FIRSTRUN-101: another game's question holds Continue again", () => {
        const { switchTo } = openGame();
        pastQuiet();
        expect(continueButton().disabled).toBe(false);
        switchTo('h');
        expect(continueButton().disabled).toBe(true);
    });
});
