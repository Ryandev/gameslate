/*
 * The pictures in a game's gallery (docs/specs/site.md, SITE-26). Doom's are Freedoom, taken from the
 * demo at build. Any other game's come from the folder `MABEL_SITE_PICTURES` names, with a
 * `pictures.json`: fetch-tab-pictures.mjs fills it for the published site (SITE-38). A picture whose
 * file the folder lacks is left out; a view with no picture gets no page, and a game with none gets no
 * gallery.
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
                src: 'shots/map-tablet.jpg',
                alt: 'The Map on a tablet: Freedoom’s first level with the player and the pins around',
            },
            phone: { src: 'shots/map.jpg', alt: 'The Map on a phone: the same level' },
        },
        items: {
            tablet: {
                src: 'shots/items-tablet.jpg',
                alt: 'Items on a tablet: weapons and keys, greyed until found',
            },
            phone: { src: 'shots/items.jpg', alt: 'Items on a phone' },
        },
        missions: {
            tablet: {
                src: 'shots/missions-tablet.jpg',
                alt: 'Missions on a tablet: the key, the exit and each secret',
            },
            phone: { src: 'shots/missions.jpg', alt: 'Missions on a phone' },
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
        if (fs.existsSync(path.join(folder, p.file)))
            return { src: `pictures/${p.file}`, alt: p.alt };
        console.warn(`left out of the site: ${folder} has no ${p.file}`);
        return undefined;
    };
    const viewsOf = g =>
        VIEWS.map(([v]) => [
            v,
            { tablet: picture(g[v]?.tablet), phone: picture(g[v]?.phone) },
        ]).filter(([, { tablet, phone }]) => tablet || phone);
    const games = Object.entries(listed).flatMap(([id, g]) => {
        if (!g.credit) throw new Error(`pictures.json: ${id} has no credit`);
        const game = picture(g.game);
        const views = viewsOf(g);
        if (!game && views.length === 0) return [];
        return [[id, { credit: g.credit, game, ...Object.fromEntries(views) }]];
    });
    return { ...FREEDOOM, ...Object.fromEntries(games) };
}
