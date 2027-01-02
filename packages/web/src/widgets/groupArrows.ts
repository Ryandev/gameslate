import type { KeyboardEvent } from 'react';
import { padKeys } from '../gamepad/arrowFocus.js';

/*
 * The arrow keys inside a row of buttons that says it is tabs or a choice (STEAMENTRY-33): Left and
 * Right move the focus to the next or previous button, wrapping as a radio group does (ChoiceRows),
 * and Home and End go to the ends. Put it on the row's own element as `onKeyDown`. It only moves the
 * focus, never picks, and every button stays in the tab order, so Tab reaches them all as before.
 */

/* what each key does: a step along the row, or the first or last button */
const STEP: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };

/* Alt or Cmd with an arrow is the browser's Back and assistive tech's: never ours */
const withModifier = (press: KeyboardEvent) =>
    press.altKey || press.metaKey || press.ctrlKey || press.shiftKey;

export function moveAlongButtons(press: KeyboardEvent<HTMLElement>): void {
    /* a controller's arrows move the focus through the page itself (useArrowFocus) */
    if (padKeys.has(press.nativeEvent) || withModifier(press)) return;
    const buttons = [...press.currentTarget.querySelectorAll('button:not([disabled])')];
    /* only while a button of this row has the focus: the Map's own arrows stay the map's */
    const at = buttons.findIndex(button => button === document.activeElement);
    if (at < 0) return;
    const step = STEP[press.key];
    const target = (() => {
        if (step !== undefined) return buttons[(at + step + buttons.length) % buttons.length];
        if (press.key === 'Home') return buttons[0];
        if (press.key === 'End') return buttons.at(-1);
        return undefined;
    })();
    if (!(target instanceof HTMLElement)) return;
    press.preventDefault();
    target.focus();
}
