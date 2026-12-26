import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { guard } from '@gameslate/sdk';
import { SettingsButton, SettingsButtons } from './SettingsButton.js';

/* how many popups are open: a second one is a bug, never a popup on a popup (SETTINGS-152) */
let openPopups = 0;
const SCROLL_LOCK_CLASS = 'settings-popup-open';

/** What the popup says before it asks, what it asks, and what it does. */
export interface SettingsPopupProps {
    title: string;
    /** what goes when the player says yes */
    goes: string;
    /** what stays (SETTINGS-154) */
    stays: string;
    /** the word on the button that does it */
    confirm: string;
    /** `danger` for Delete and Remove, `next` for Update and Install */
    kind: 'next' | 'danger';
    onConfirm: () => void;
    onCancel: () => void;
}

/**
 * A popup is one short question or answer (SETTINGS-152 to 154): never over another popup;
 * tapping outside it or Escape cancels; Cancel has the focus first; the page behind doesn't
 * scroll; it says what goes and what stays before it asks, and it is the only confirmation, so
 * its button does the thing.
 */
export function SettingsPopup(props: SettingsPopupProps) {
    const { onCancel } = props;
    const titleId = useId();
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        guard(openPopups === 0, 'a popup was opened over a popup');
        openPopups++;
        document.documentElement.classList.add(SCROLL_LOCK_CLASS);
        return () => {
            openPopups--;
            document.documentElement.classList.remove(SCROLL_LOCK_CLASS);
        };
    }, []);
    useEffect(() => {
        const onKey = (ev: globalThis.KeyboardEvent) => {
            if (ev.key === 'Escape') onCancel();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onCancel]);
    /* Tab stays inside the popup */
    const keepFocusIn = (ev: KeyboardEvent) => {
        if (ev.key !== 'Tab') return;
        const buttons = [...(box.current?.querySelectorAll('button') ?? [])];
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
            ev.preventDefault();
            last?.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
            ev.preventDefault();
            first?.focus();
        }
    };
    return (
        <div className="settings-popup-backdrop" onClick={onCancel}>
            <div
                ref={box}
                className="settings-popup"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                onClick={e => e.stopPropagation()}
                onKeyDown={keepFocusIn}
            >
                <h2 id={titleId}>{props.title}</h2>
                <dl className="settings-popup-says">
                    <dt>Goes</dt>
                    <dd>{props.goes}</dd>
                    <dt>Stays</dt>
                    <dd>{props.stays}</dd>
                </dl>
                <SettingsButtons>
                    <SettingsButton kind="plain" onClick={onCancel} autoFocus>
                        Cancel
                    </SettingsButton>
                    <SettingsButton kind={props.kind} onClick={props.onConfirm}>
                        {props.confirm}
                    </SettingsButton>
                </SettingsButtons>
            </div>
        </div>
    );
}
