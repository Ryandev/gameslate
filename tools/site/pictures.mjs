/*
 * The pictures in a game's gallery (docs/specs/site.md, SITE-26). Doom's are Freedoom, taken from the
 * demo at build. Any other game's come from a folder with a `pictures.json`, which is not in the
 * repository: `MABEL_SITE_PICTURES` names it for a look on this machine. A view with no
 * picture gets no page, and a game with none gets no gallery. The folder the published site is built
 * with holds the tabs' pictures alone (SITE-38), so no list, and no gallery but Doom's.
 *
 *   { "<gameId>": { "credit": "…", "game": { "file": "x.webp", "alt": "…" },
 *       "map": { "tablet": { "file", "alt" }, "phone": { "file", "alt" } }, "items": …, … } }
 */
import fs from 'node:fs';
import path from 'node:path';

/** The gallery's views after the first page, by the name the page gives them. */
export const VIEWS = [
    ['map', 'Map'],
    ['items', 'Items'],
    ['missions', 'Missions'],
    ['manual', 'Manual'],
];

const FREEDOOM = {
    doom: {
        credit: 'Pictures: Freedoom, a free game that runs on the same engine.',
        game: {
            src: 'assets/game.jpg',
            alt: 'Freedoom’s first level: a corridor seen over the player’s gun',
        },
        map: {
            tablet: {
                src: 'shots/map-tablet.png',
                alt: 'The Map on a tablet: Freedoom’s first level with the player and the pins around',
            },
            phone: { src: 'shots/map.png', alt: 'The Map on a phone: the same level' },
        },
        items: {
            tablet: {
                src: 'shots/items-tablet.png',
                alt: 'Items on a tablet: weapons and keys, greyed until found',
            },
            phone: { src: 'shots/items.png', alt: 'Items on a phone' },
        },
        missions: {
            tablet: {
                src: 'shots/missions-tablet.png',
                alt: 'Missions on a tablet: the key, the exit and each secret',
            },
            phone: { src: 'shots/missions.png', alt: 'Missions on a phone' },
        },
    },
};

/** The folder with games' own pictures, or null: no such folder is part of the repository. */
export const picturesFolder = (env = process.env) => env.MABEL_SITE_PICTURES || null;

/** Every game's pictures, by game id; each `src` is from the site's root. */
export function readPictures(folder = picturesFolder()) {
    if (!folder) return FREEDOOM;
    const list = path.join(folder, 'pictures.json');
    if (!fs.existsSync(list)) return FREEDOOM;
    const listed = JSON.parse(fs.readFileSync(list, 'utf8'));
    const picture = p => {
        if (!p) return undefined;
        if (!/^[A-Za-z0-9._-]+\.(?:png|jpe?g|webp)$/.test(p.file ?? '') || !p.alt)
            throw new Error(
                `pictures.json: ${JSON.stringify(p)} needs a file name and an alt text`,
            );
        return { src: `pictures/${p.file}`, alt: p.alt };
    };
    const games = Object.entries(listed).map(([id, g]) => {
        if (!g.credit) throw new Error(`pictures.json: ${id} has no credit`);
        const views = VIEWS.flatMap(([v]) =>
            g[v] ? [[v, { tablet: picture(g[v].tablet), phone: picture(g[v].phone) }]] : [],
        );
        return [id, { credit: g.credit, game: picture(g.game), ...Object.fromEntries(views) }];
    });
    return { ...FREEDOOM, ...Object.fromEntries(games) };
}
