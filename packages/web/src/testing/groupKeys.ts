import { act } from 'react';
import { guard } from '@mabelguide/sdk';
import { padKeys } from '../gamepad/arrowFocus.js';

/* One key pressed on the button in focus, as a keyboard makes it (or a controller, which marks the event
 * as its own): what the tests of a button group's arrow keys share (STEAMENTRY-33). */
export function pressOnFocus(
    key: string,
    how: { pad?: boolean; shift?: boolean } = {},
): KeyboardEvent {
    const event = new KeyboardEvent('keydown', {
        key,
        shiftKey: how.shift === true,
        bubbles: true,
        cancelable: true,
    });
    if (how.pad === true) padKeys.add(event);
    act(() => {
        /* the answer is read from the event's own defaultPrevented, which the caller gets back */
        void (document.activeElement ?? document.body).dispatchEvent(event);
    });
    return event;
}

/** The text of the button that has the focus. */
export const focusedLabel = () => document.activeElement?.textContent?.trim();

export function focusButton(button: Element | undefined): void {
    guard(button instanceof HTMLElement, 'no button to focus');
    act(() => button.focus());
}
