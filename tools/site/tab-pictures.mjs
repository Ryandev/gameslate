/*
 * The pictures of the front page's tabs (docs/specs/site.md, SITE-07): the app beside a different game
 * in each. They hold game art, so they are not in the repository: they come from the folder
 * `MABEL_SITE_PICTURES` names, which fetch-tab-pictures.mjs fills, by the names below. A tab with no picture shows its
 * words in the frame, never another game's picture, and the site is not published so (SITE-28).
 */
import fs from 'node:fs';
import path from 'node:path';

const picture = (id, credit, alt, phone = false) => ({
    credit,
    alt,
    tablet: `tab-${id}.webp`,
    ...(phone ? { phone: `tab-${id}-phone.webp` } : {}),
});

/** By tab id. `phone` is there where the tablet's words are too small to read on a phone. */
export const TAB_PICTURES = {
    map: picture(
        'map',
        'Silent Hill © Konami',
        'The Map in Silent Hill, tilted: the hospital’s rooms seen from above, and an arrow for Harry',
    ),
    items: picture(
        'items',
        'The Legend of Zelda: Ocarina of Time © Nintendo',
        'Items in Ocarina of Time: what Link carries, with a question mark for each thing not found yet',
    ),
    missions: picture(
        'missions',
        'Final Fantasy VII © Square Enix',
        'Missions in Final Fantasy VII: next is to collect the finishing touches in Wall Market',
    ),
    manual: picture(
        'manual',
        'Castlevania: Symphony of the Night © Konami',
        'The Manual in Castlevania: Symphony of the Night, open on an enemy, the Bone Scimitar',
    ),
    chat: picture(
        'chat',
        'The Legend of Zelda: Majora’s Mask © Nintendo',
        'Chat in Majora’s Mask: how to beat a Chuchu, with the hint styles Subtle, Guided and Direct above',
        true,
    ),
    guide: picture(
        'guide',
        'Chrono Trigger © Square Enix',
        'A walkthrough of your own open in its tab, beside Chrono Trigger’s Map, Items and Missions',
        true,
    ),
};

/** The files the tabs need that `folder` lacks; every one of them when there is no folder. */
export const missingTabPictures = folder =>
    Object.values(TAB_PICTURES)
        .flatMap(p => [p.tablet, p.phone ?? []].flat())
        .filter(f => !folder || !fs.existsSync(path.join(folder, f)));
