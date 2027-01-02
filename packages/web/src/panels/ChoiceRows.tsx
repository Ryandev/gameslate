import { useId, type KeyboardEvent } from 'react';
import { padKeys } from '../gamepad/arrowFocus.js';
import { guard } from '@mabelguide/sdk';

/*
 * One choice out of a short, fixed list (SETTINGS-354): every choice shown at once as a row, one
 * marked, each with its line where it has one. A tap anywhere on a row picks it at once. Used by
 * the first-open spoiler question (`look="ask"`), by Settings (`look="settings"`), and as a switch of
 * two sides with the chosen one lit (`look="switch"`, SHELL-76), whose legend is only read out.
 */

export interface ChoiceOption<T extends string> {
    value: T;
    label: string;
    /** the line under the name, read out as the radio button's description */
    help?: string;
}

/** `picked`: a tap, Space, Enter or a controller's A. `passed`: an arrow key moved the choice here,
 * perhaps on its way to another row. */
export type ChoiceMade = 'picked' | 'passed';

const ARROW_STEP: Record<string, number> = {
    ArrowDown: 1,
    ArrowRight: 1,
    ArrowUp: -1,
    ArrowLeft: -1,
};

/* Alt or Cmd with an arrow is the browser's Back and assistive tech's: never ours */
const withModifier = (e: KeyboardEvent) => e.altKey || e.metaKey || e.ctrlKey || e.shiftKey;

/* Up and Down stop at the ends and leave the group (the focus moves on, STEAMENTRY-03): a player with only
 * the arrow keys, as a controller mapped to them is, could never leave it otherwise. Left and Right wrap,
 * as radio buttons do. A switch's sides stand side by side, so Up and Down always leave it (SHELL-76). */
function leavesGroup(key: string, to: { row: number; rows: number; stacked: boolean }): boolean {
    if (key !== 'ArrowUp' && key !== 'ArrowDown') return false;
    return !to.stacked || to.row < 0 || to.row >= to.rows;
}

/* The key goes on to the page: what moves the focus there listens on the window (useArrowFocus) and has
 * its turn first. Then the browser's own answer is stopped, for it would choose the next radio button. */
function leaveToPage(pressed: KeyboardEvent): void {
    const key = pressed.nativeEvent;
    window.addEventListener('keydown', seen => seen === key && seen.preventDefault(), {
        once: true,
    });
}

export function ChoiceRows<T extends string>(props: {
    /** the group's visible name (Settings); a pop-up names it by its own question instead */
    legend?: string;
    labelledBy?: string;
    options: readonly ChoiceOption<T>[];
    /** the row marked; null while none is chosen */
    value: T | null;
    onChange: (value: T, how: ChoiceMade) => void;
    /** a tap on the row already marked: nothing changes, but the player has chosen it */
    onKeep?: () => void;
    look: 'ask' | 'settings' | 'switch';
}) {
    guard(
        (props.legend === undefined) !== (props.labelledBy === undefined),
        'a choice group is named by a legend or by labelledBy, one of them',
    );
    const id = useId();
    const { options } = props;
    /* the arrow keys move the choice, as native radio buttons do */
    const onKeyDown = (e: KeyboardEvent<HTMLFieldSetElement>) => {
        /* a controller's arrows leave the group (they move the focus; A chooses): they never
         * change the choice (STEAMENTRY-03) */
        if (padKeys.has(e.nativeEvent) || withModifier(e)) return;
        /* the row that has the focus is not always the chosen one: a focus that moved in from
         * outside lands on the first */
        const inputs = [...e.currentTarget.querySelectorAll('input')];
        const focused = inputs.findIndex(i => i === document.activeElement);
        /* a browser gives Enter no meaning on a radio button, and a controller's A comes as Enter
         * from Steam's layouts (STEAMENTRY-03) */
        if (e.key === 'Enter' && !e.repeat) {
            /* used here: a pick may close this question, and the browser would press whatever has the
             * focus next with the same Enter (SETTINGS-838) */
            e.preventDefault();
            const here = options[focused];
            if (here) props.onChange(here.value, 'picked');
            return;
        }
        const step = ARROW_STEP[e.key];
        if (step === undefined) return;
        /* from the row that has the focus, else from the chosen one */
        const at = focused >= 0 ? focused : options.findIndex(o => o.value === props.value);
        const to = { row: at + step, rows: options.length, stacked: props.look !== 'switch' };
        if (leavesGroup(e.key, to)) return leaveToPage(e);
        const next = options[(at + step + options.length) % options.length];
        if (!next) return;
        e.preventDefault();
        props.onChange(next.value, 'passed');
        inputs[options.indexOf(next)]?.focus();
    };
    return (
        <fieldset
            className={`choice-rows choice-rows-${props.look}`}
            aria-labelledby={props.labelledBy}
            onKeyDown={onKeyDown}
        >
            {props.legend !== undefined && (
                <legend className={props.look === 'switch' ? 'visually-hidden' : 'choice-legend'}>
                    {props.legend}
                </legend>
            )}
            {options.map((o, i) => {
                const chosen = o.value === props.value;
                return (
                    <label key={o.value} className={chosen ? 'choice-row is-chosen' : 'choice-row'}>
                        <input
                            type="radio"
                            name={`${id}-choice`}
                            value={o.value}
                            checked={chosen}
                            aria-describedby={o.help === undefined ? undefined : `${id}-${i}-help`}
                            onChange={() => props.onChange(o.value, 'picked')}
                            onClick={chosen ? props.onKeep : undefined}
                        />
                        <span className="choice-row-text">
                            <span className="choice-row-name">{o.label}</span>
                            {o.help !== undefined && (
                                <span id={`${id}-${i}-help`} className="choice-row-desc">
                                    {o.help}
                                </span>
                            )}
                        </span>
                        {props.look !== 'switch' && (
                            <span className="choice-row-tick" aria-hidden="true">
                                {chosen ? '✓' : ''}
                            </span>
                        )}
                    </label>
                );
            })}
        </fieldset>
    );
}
