/*
 * What the published site says it was made from (docs/specs/site.md, SITE-52, 54): `made-from.json`, with the
 * version of Mabel and of each plugin it lists, which plugin each game is, and the newest releases it refused and when. No install is
 * needed to read it.
 */
import { Misfit, ask } from './github.mjs';
import { MADE_FROM, SITE_URL } from './shell.mjs';
import { isVersion } from './support.mjs';

/** How long a refused release is left alone before it is tried again. */
export const RETRY_MS = 24 * 60 * 60 * 1000;

const versionOr = (value, other) => (typeof value === 'string' && isVersion(value) ? value : other);

/** The file's content for a site made from `support`. */
export const madeFromOf = ({ release, plugins, refused = {} }) => ({
    mabel: release,
    plugins: Object.fromEntries(plugins.map(p => [p.id, p.version])),
    games: Object.fromEntries(plugins.flatMap(p => p.games.map(g => [g.gameId, p.id]))),
    refused,
});

/** `plugins`, each id's version, `games`, each game's plugin, and `refused`, each id's `{ version, at }`; ''
 * where it names no version, and 0 for a time that hasn't come. All are empty for a site published before the file was. */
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
    const until = now();
    const timeOf = at => (Number.isFinite(at) && at <= until ? at : 0);
    return {
        games: new Map(Object.entries(made?.games ?? {})),
        plugins: new Map(
            Object.entries(made?.plugins ?? {}).map(([id, v]) => [id, versionOr(v, '')]),
        ),
        refused: new Map(
            Object.entries(made?.refused ?? {}).map(([id, r]) => [
                id,
                { version: versionOr(r?.version, ''), at: timeOf(r?.at) },
            ]),
        ),
    };
}
