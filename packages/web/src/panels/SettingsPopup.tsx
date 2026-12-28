import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { guard } from '@gameslate/sdk';
import { SettingsButton, SettingsButtons } from './SettingsButton.js';

/* how many popups are open: a second one is a bug, never a popup on a popup (SETTINGS-160) */
let openPopups = 0;
const SCROLL_LOCK_CLASS = 'settings-popup-open';
const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** A notice: one short thing said, and a Close that has the focus first (SETTINGS-430). */
export interface NoticePopupProps {
    title: string;
    kind: 'notice';
    /** what it says */
    says: string;
    onCancel: () => void;
    extra?: ReactNode;
}

/** What the popup says before it asks, what it asks, and what it does. */
export interface AskingPopupProps {
    title: string;
    /** what goes when the player says yes */
    goes: string;
    /** what stays (SETTINGS-162) */
    stays: string;
    /** the word on the button that does it */
    confirm: string;
    /** `danger` for Delete and Remove, `next` for Update and Install */
    kind: 'next' | 'danger';
    onConfirm: () => void;
    onCancel: () => void;
    /** the action is under way: its button is disabled until the answer comes (SETTINGS-587) */
    busy?: boolean;
    /** a control or a line between what it says and its buttons (SETTINGS-430) */
    extra?: ReactNode;
}

export type SettingsPopupProps = AskingPopupProps | NoticePopupProps;

/* what the popup says: one line for a notice, else what goes and what stays (SETTINGS-162, 415) */
function Says(props: SettingsPopupProps) {
    if (props.kind === 'notice') return <p className="settings-popup-notice">{props.says}</p>;
    return (
        <dl className="settings-popup-says">
            <dt>Goes</dt>
            <dd>{props.goes}</dd>
            <dt>Stays</dt>
            <dd>{props.stays}</dd>
        </dl>
    );
}

/**
 * A popup is one short question or answer (SETTINGS-160 to 162): never over another popup;
 * tapping outside it or Escape cancels; Cancel has the focus first and the opener has it back on closing; the page behind doesn't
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
    /* the focus goes back to what opened the popup when it closes (SETTINGS-161): read in the
     * first render, before Cancel's autofocus takes it */
    const [opener] = useState(() => document.activeElement);
    useEffect(() => {
        const el = box.current;
        return () => {
            /* only when the popup is really gone: StrictMode's trial unmount runs this with the
             * popup still in the page, and the focus then is Cancel's, not the opener's */
            if (el?.isConnected) return;
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
        };
    }, [opener]);
    /* Escape cancels the popup and nothing else: taken in the capture phase and stopped, so the
     * shell's own Escape (which leaves Settings) never sees it */
    useEffect(() => {
        const onKey = (ev: globalThis.KeyboardEvent) => {
            if (ev.key !== 'Escape') return;
            ev.preventDefault();
            ev.stopPropagation();
            onCancel();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onCancel]);
    /* Tab stays inside the popup: over everything that can take the focus, not its buttons only */
    const keepFocusIn = (ev: KeyboardEvent) => {
        if (ev.key !== 'Tab') return;
        const inside = [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
        const first = inside[0];
        const last = inside[inside.length - 1];
        const at = document.activeElement;
        if (ev.shiftKey && (at === first || !box.current?.contains(at))) {
            ev.preventDefault();
            last?.focus();
        } else if (!ev.shiftKey && (at === last || !box.current?.contains(at))) {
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
                <Says {...props} />
                {props.extra}
                <SettingsButtons inPopup>
                    <SettingsButton kind="plain" onClick={onCancel} autoFocus>
                        {props.kind === 'notice' ? 'Close' : 'Cancel'}
                    </SettingsButton>
                    {props.kind !== 'notice' && (
                        <SettingsButton
                            kind={props.kind}
                            onClick={props.onConfirm}
                            disabled={props.busy === true}
                        >
                            {props.confirm}
                        </SettingsButton>
                    )}
                </SettingsButtons>
            </div>
        </div>
    );
}
