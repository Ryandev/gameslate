import { collectPageErrors } from './ui-check-csp.mjs';

/* Optional local-assets files the demo doesn't extract: their 404s are expected. A notes file (check
 * notes, a pack's actorNotes) is "not built" when missing (checkNotes.ts). */
const NOT_BUILT = /\/local-assets\/[^/]+\/(assets-manifest|manifest|notes\/[\w.-]+)\.json$/;
/* a game's written hints, which a plugin may leave out (the sdk's plugin-registry.ts) */
const NO_HINTS = /\/registry\/games\/[^/]+\/hints\.json$/;
const mayBeMissing = url => NOT_BUILT.test(url) || NO_HINTS.test(url);

/** What goes wrong on `page` from now on, before its first load: script errors, the console's, and every
 * request answered with a failure. */
export async function watchPage(page) {
    const errors = [];
    await collectPageErrors(page, errors);
    page.on('console', message => {
        // Resource failures are judged by URL below; the console line carries no URL.
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
            errors.push(message.text());
    });
    page.on('response', response => {
        if (response.status() >= 400 && !mayBeMissing(response.url()))
            errors.push(`${response.status()} ${response.url()}`);
    });
    return errors;
}
