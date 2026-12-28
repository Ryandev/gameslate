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
    autoFocus?: boolean;
}) {
    return (
        <button
            type="button"
            className={`settings-btn settings-btn-${props.kind}`}
            onClick={props.onClick}
            disabled={props.disabled}
            autoFocus={props.autoFocus}
        >
            {props.children}
        </button>
    );
}

/** Buttons that belong together: the same width, stacked, on the right. */
export function SettingsButtons(props: { children: ReactNode }) {
    return <div className="settings-btns">{props.children}</div>;
}
