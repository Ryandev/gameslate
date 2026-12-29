/*
 * The questions and sheets that can sit over Settings, found one way for the pad, the arrows and
 * Escape (STEAMENTRY-03, 04): a dialog or an alert dialog, in the page or (a pop-up the shell
 * draws) beside it.
 */

export const DIALOGS = '[role="dialog"], [role="alertdialog"]';
const MODAL = '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';

/** The question or sheet that is open, if any. */
export const openDialog = (page: Element | null): Element | null =>
    page?.querySelector(DIALOGS) ?? document.querySelector(DIALOGS);

/** The open modal question, whose controls the focus keeps to. */
export const openModal = (page: Element | null): Element | null =>
    page?.querySelector(MODAL) ?? document.querySelector(MODAL);

/* the words of a button that puts a question away without answering it: not "Not now", which a
 * question may keep as the player's answer */
const AWAY = /^(Cancel|Close|No|Done)$/;

/** Presses the dialog's own way out (Cancel, Close, No, Done), if it has one; none is guessed. */
export function pressAway(dialog: Element): void {
    for (const b of dialog.querySelectorAll<HTMLButtonElement>('button:not([disabled])')) {
        if (AWAY.test(b.textContent?.trim() ?? '') || b.getAttribute('aria-label') === 'Close') {
            b.click();
            return;
        }
    }
}
