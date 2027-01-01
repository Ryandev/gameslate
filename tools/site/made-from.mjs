/*
 * What the published site says it was made from (docs/specs/site.md, SITE-52, 54): `made-from.json`, with the
 * version of Mabel and of each plugin it lists, and the newest releases it refused and when. No install is
 * needed to read it.
 */
import { Misfit, ask } from './github.mjs';
import { MADE_FROM, SITE_URL } from './shell.mjs';
import { isVersion } from './support.mjs';

/** How long a refused release is left alone before it is tried again. */
export const RETRY_MS = 24 * 60 * 60 * 1000;

const versionOr = (value, other) => (typeof value === 'string' && isVersion(value) ? value : other);

/** `plugins`, each id's version, and `refused`, each id's `{ version, at }`; '' where it names no version.
 * Both are empty for a site published before the file was. */
export async function readMadeFrom({ fetch, now }) {
    let made;
    try {
        /* asked with the time, or a copy kept on the way could be up to ten minutes old */
        made = await ask({
            fetch,
            what: 'what the site was made from',
            url: `${SITE_URL}${MADE_FROM}?at=${now()}`,
            accept: 'application/json',
            mayLack: true,
        });
    } catch (e) {
        /* Recovered: our own file, and broken. It counts as none, and the next publish writes it again. */
        if (!(e instanceof Misfit)) throw e;
    }
    return {
        plugins: new Map(
            Object.entries(made?.plugins ?? {}).map(([id, v]) => [id, versionOr(v, '')]),
        ),
        refused: new Map(
            Object.entries(made?.refused ?? {}).map(([id, r]) => [
                id,
                { version: versionOr(r?.version, ''), at: Number.isFinite(r?.at) ? r.at : 0 },
            ]),
        ),
    };
}
