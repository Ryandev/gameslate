import { useEffect, useState, type KeyboardEvent, type RefObject } from 'react';

/* what a popup or sheet keeps the focus to and gives it back to (SETTINGS-161): shared by the
 * popup, the share sheet and the report sheet */
const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The focus goes back to what opened the sheet when it closes: read in the first render, before
 * the sheet's own autofocus takes it. */
export function useRestoreFocus(box: RefObject<HTMLElement | null>): void {
    const [opener] = useState(() => document.activeElement);
    useEffect(() => {
        const el = box.current;
        return () => {
            /* only when the sheet is really gone: StrictMode's trial unmount runs this with the
             * sheet still in the page, and the focus then is the sheet's own, not the opener's */
            if (el?.isConnected) return;
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
        };
    }, [box, opener]);
}

/** Tab stays inside the sheet: over everything that can take the focus, not its buttons only. */
export function keepFocusIn(box: RefObject<HTMLElement | null>, ev: KeyboardEvent): void {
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
}
