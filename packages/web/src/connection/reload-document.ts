/** Loads the page's document again: the one place the page does it, so a test can see it happen. A
 * page that was unpaired and now is paired needs a new document, or its guides' sites stay
 * blocked by the strict policy the unpaired one was sent with (PAIRING-70), and a reload is the
 * opening that claims when GameSlate has no primary device (PAIRING-59, 72). */
export function reloadDocument(): void {
    window.location.reload();
}
