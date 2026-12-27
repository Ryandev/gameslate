import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { SPOILER_LEVEL_LABELS, SPOILER_LEVELS, type SpoilerLevel } from '@gameslate/sdk';
import {
    gameToAskAbout,
    levelFor,
    withLevel,
    type SpoilerPrefs,
} from '../spoilers/spoiler-prefs.js';
import { SPOILER_LEVEL_HELP } from './SpoilerSection.js';

/*
 * The first time a game is opened here, a pop-up over the whole app asks how much to show
 * (SPOILERS-03): one radio button per level, "Continue" to answer. It needs an answer, so a tap
 * outside it and Escape do nothing, and everything behind it is inert while it's up.
 */

/* how many pop-ups hold each element inert: it is freed when the last lets go, not the first */
const holders = new Map<Element, number>();

/** Everything in `<body>` but `keep` is inert until the returned undo runs. Two pop-ups at once
 * (a late one over an earlier) each hold it, and it stays inert until both are gone. */
export function inertAllBut(keep: HTMLElement): () => void {
    const others = [...document.body.children].filter(
        el => el !== keep && (holders.has(el) || !el.hasAttribute('inert')),
    );
    for (const el of others) {
        holders.set(el, (holders.get(el) ?? 0) + 1);
        el.setAttribute('inert', '');
    }
    return () => {
        for (const el of others) {
            const left = (holders.get(el) ?? 1) - 1;
            if (left > 0) holders.set(el, left);
            else {
                holders.delete(el);
                el.removeAttribute('inert');
            }
        }
    };
}

/* Escape does nothing while the pop-up is up, wherever the focus is (a tap on its text leaves it
 * on <body>): caught on the way down, so a page behind it (Settings, a sheet) doesn't close on it */
function swallowEscape(e: globalThis.KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
}

/* Tab and Shift+Tab go round the pop-up's own stops (from the pop-up itself, as it opens, Tab
 * goes on to the level chosen) */
export function holdTab(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== 'Tab') return;
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('input:checked, button')];
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === e.currentTarget)) {
        e.preventDefault();
        last?.focus();
    } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first?.focus();
    }
}

/** The pop-up itself, drawn over the whole app (SPOILERS-03). */
export function SpoilerFirstOpen(props: {
    gameTitle: string;
    level: SpoilerLevel;
    onContinue: (level: SpoilerLevel) => void;
}) {
    const [level, setLevel] = useState(props.level);
    const backdrop = useRef<HTMLDivElement>(null);
    const dialog = useRef<HTMLElement>(null);
    const id = useId();
    /* in the commit, not after the paint: a passive effect let a loaded browser draw the pop-up
     * with the focus outside it and the app behind still live (75 ms on a loaded iPad check) */
    useLayoutEffect(() => {
        const node = backdrop.current;
        if (!node) return;
        const undo = inertAllBut(node);
        window.addEventListener('keydown', swallowEscape, true);
        /* the pop-up, not a radio: a radio focused as it opens draws a focus ring over the chosen
         * row's gold, two marks on one row before anything was pressed */
        dialog.current?.focus();
        return () => {
            window.removeEventListener('keydown', swallowEscape, true);
            undo();
        };
    }, []);
    return createPortal(
        <div
            ref={backdrop}
            className="settings-backdrop spoiler-ask-backdrop"
            /* a tap outside keeps the focus in the pop-up and answers nothing */
            onMouseDown={e => {
                if (e.target === e.currentTarget) e.preventDefault();
            }}
        >
            <section
                ref={dialog}
                className="settings-modal spoiler-ask"
                role="dialog"
                aria-modal="true"
                aria-labelledby={`${id}-title`}
                tabIndex={-1}
                onKeyDown={holdTab}
            >
                <h2 id={`${id}-title`} className="spoiler-ask-title">
                    {`Spoilers in ${props.gameTitle}`}
                </h2>
                <p id={`${id}-question`} className="spoiler-ask-question">
                    How much should GameSlate show of what you haven’t seen yet? You can change it
                    later in Settings.
                </p>
                <fieldset className="spoiler-levels" aria-labelledby={`${id}-question`}>
                    {SPOILER_LEVELS.map(l => (
                        <label
                            key={l}
                            className={
                                l === level ? 'spoiler-level-row is-chosen' : 'spoiler-level-row'
                            }
                        >
                            <input
                                type="radio"
                                name={`${id}-level`}
                                value={l}
                                checked={l === level}
                                onChange={() => setLevel(l)}
                            />
                            <span className="spoiler-level-text">
                                <span className="spoiler-level-name">
                                    {SPOILER_LEVEL_LABELS[l]}
                                </span>
                                <span className="spoiler-level-desc">{SPOILER_LEVEL_HELP[l]}</span>
                            </span>
                        </label>
                    ))}
                </fieldset>
                <button
                    type="button"
                    className="tool-btn active spoiler-continue"
                    onClick={() => props.onContinue(level)}
                >
                    Continue
                </button>
            </section>
        </div>,
        document.body,
    );
}

/** The question for the game open, while this device hasn't asked about it (SPOILERS-03). */
export function SpoilerQuestion(props: {
    spoilers: SpoilerPrefs;
    gameId: string | null;
    packLoaded: boolean;
    titleOf: (gameId: string) => string;
    onUpdate: (change: (prev: SpoilerPrefs) => SpoilerPrefs) => void;
}) {
    const gameId = gameToAskAbout(props.spoilers, props.gameId, props.packLoaded);
    if (gameId === null) return null;
    return (
        <SpoilerFirstOpen
            key={gameId}
            gameTitle={props.titleOf(gameId)}
            level={levelFor(props.spoilers, gameId)}
            onContinue={level => props.onUpdate(prev => withLevel(prev, gameId, level))}
        />
    );
}
