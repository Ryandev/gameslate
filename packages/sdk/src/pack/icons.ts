import type { Manual } from '../ref-manual-schema.js';
import type { PackData } from './pack-schema.js';

/** The game's own pictures a pack names, by where the app draws each. */
export interface IconUse {
    logo: string | undefined;
    /** panel id → icon */
    tabs: Partial<Record<string, string>>;
    /** counter id → icon (the Items tab's counters, and a counter-row `count` cell's) */
    counters: Record<string, string>;
    /** item id → icon (slot grids, the guide's and Reference's item pictures) */
    items: Record<string, string>;
    /** `<section id>/<entry id>` → icon, for a Ref entry with no `item` (QUEST-08): its row's,
     * card's or slot's picture. An entry with an `item` shows the item's, counted in `items` */
    referenceEntries: Record<string, string>;
    /** the manual's pictures (REFMAN-18): `logo`, `<section id>` for an on-screen picture and
     * `<section id>/<n>` (n from 1) for a callout's icon */
    manual: Record<string, string>;
    /** counter-row `held` cell id → icon (the Items tab's counter row) */
    heldCells: Record<string, string>;
    /** pin rule id → icon (a map pin's token) */
    pins: Record<string, string>;
}

function manualIcons(manual: Manual | undefined): Record<string, string> {
    const pairs: Array<[string, string]> = [];
    if (manual?.logo !== undefined) pairs.push(['logo', manual.logo]);
    for (const s of manual?.sections ?? []) {
        if (s.kind !== 'onScreen') continue;
        pairs.push([s.id, s.picture]);
        s.callouts.forEach((c, i) => {
            if (c.icon !== undefined) pairs.push([`${s.id}/${i + 1}`, c.icon]);
        });
    }
    return Object.fromEntries(pairs);
}

/**
 * Which of the game's own pictures (icon ids the plugin's asset code extracts from the player's
 * files, served from `/local-assets/<game>/icons/<icon>.<png|webp>`) a pack shows where. A criterion
 * about a picture is held by a test of this, not by one that the value under it decodes (the
 * build skill, "Acceptance criteria").
 *
 * Not counted: a pin category's `icon` (one of the sdk's glyphs, drawn without the player's
 * files) and a collectible set's `icon` (the app doesn't draw it). Not seen: the Items tab's
 * plain list draws `icons/<item id>` for any item id the player's files built a picture
 * of, `icon` or not, so a pack listing no icons can still show them: a plugin whose asset code
 * builds icons under item ids gives those items `icon: '<item id>'` (the build skill says so).
 */
export function iconUse(pack: PackData): IconUse {
    const byId = (entries: ReadonlyArray<{ id: string; icon?: string | undefined }>) =>
        Object.fromEntries(entries.flatMap(e => (e.icon === undefined ? [] : [[e.id, e.icon]])));
    return {
        logo: pack.theme?.logo,
        tabs: { ...pack.theme?.tabIcons },
        counters: byId(pack.catalogue.counters),
        items: byId(pack.catalogue.items),
        referenceEntries: Object.fromEntries(
            pack.catalogue.reference.flatMap(sec =>
                sec.entries.flatMap(e =>
                    e.icon === undefined || e.item !== undefined
                        ? []
                        : [[`${sec.id}/${e.id}`, e.icon]],
                ),
            ),
        ),
        manual: manualIcons(pack.catalogue.manual),
        heldCells: byId(
            (pack.catalogue.counterRow ?? []).flatMap(c => (c.kind === 'held' ? [c] : [])),
        ),
        pins: byId(pack.catalogue.pinRules),
    };
}

/** Whether a pack shows any picture its asset code must build from the player's files. */
export function showsGamePictures(pack: PackData): boolean {
    const { logo, ...named } = iconUse(pack);
    return logo !== undefined || Object.values(named).some(icons => Object.keys(icons).length > 0);
}
