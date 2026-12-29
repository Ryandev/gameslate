/**
 * A control's words, the label alone: a switch's own words ("Let GameSlate read this game"), not the
 * line beside them that changes as it works ("Saving…") or the state it shows ("● On"). The Steam
 * entry's sounds and the kept focus know a control by these (STEAMENTRY-20, 22).
 */
export function labelOf(el: Element): string {
    const own = el.getAttribute('aria-label');
    if (own !== null && own !== '') return own;
    const label = el.querySelector('.opt-row-label, .settings-row-title');
    return (label ?? el).textContent?.replace(/\s+/g, ' ').trim() ?? '';
}
