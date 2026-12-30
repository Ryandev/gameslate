import type { ReactNode } from 'react';

/** Which button style a Settings button wears (SETTINGS-163): `next` is solid red, the next step
 * (Update, Install); `plain` is outlined, everything else; `danger` is a red outline and a red
 * word, for Delete and Remove only. */
export type SettingsButtonKind = 'next' | 'plain' | 'danger';

/** A Settings button: words only, so its label is a string and it takes no icon, and no
 * tooltip, so it takes no `title` (SETTINGS-163, SETTINGS-164). */
export function SettingsButton(props: {
    kind: SettingsButtonKind;
    children: string;
    onClick: () => void;
    disabled?: boolean;
    /** its press is waiting for the PC: it is dim and does nothing, but keeps the focus, which a
     * disabled button loses */
    busy?: boolean;
    autoFocus?: boolean;
}) {
    return (
        <button
            type="button"
            className={`settings-btn settings-btn-${props.kind}`}
            onClick={props.busy === true ? undefined : props.onClick}
            aria-disabled={props.busy === true ? true : undefined}
            aria-busy={props.busy === true ? true : undefined}
            disabled={props.disabled}
            autoFocus={props.autoFocus}
        >
            {props.children}
        </button>
    );
}

/** Buttons that belong together: on a page the same width, stacked, on the right; in a popup side
 * by side at the bottom right, Cancel first, stacking only when both don't fit on a line
 * (SETTINGS-163, SETTINGS-585). */
export function SettingsButtons(props: { children: ReactNode; inPopup?: boolean }) {
    return (
        <div className={props.inPopup ? 'settings-btns settings-btns-popup' : 'settings-btns'}>
            {props.children}
        </div>
    );
}
