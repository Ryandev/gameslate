import type { PackData } from './pack.js';

/**
 * Which of the game's own pictures (icon ids the plugin's asset code extracts from the player's
 * files) a pack shows where: its logo, its tabs, its counters and its items. A criterion about a
 * picture is held by a test of this, not by one that the value under it decodes (the build
 * skill, "Acceptance criteria"). Map pins draw the sdk's glyphs and aren't counted.
 */
export function iconUse(pack: PackData): {
    logo: string | undefined;
    tabs: Partial<Record<string, string>>;
    counters: Record<string, string>;
    items: Record<string, string>;
} {
    const byId = (entries: ReadonlyArray<{ id: string; icon?: string | undefined }>) =>
        Object.fromEntries(entries.flatMap(e => (e.icon === undefined ? [] : [[e.id, e.icon]])));
    return {
        logo: pack.theme?.logo,
        tabs: { ...pack.theme?.tabIcons },
        counters: byId(pack.catalogue.counters),
        items: byId(pack.catalogue.items),
    };
}

/** Whether a pack shows any picture its asset code must build from the player's files. */
export function showsGamePictures(pack: PackData): boolean {
    const use = iconUse(pack);
    return (
        use.logo !== undefined ||
        Object.keys(use.tabs).length > 0 ||
        Object.keys(use.counters).length > 0 ||
        Object.keys(use.items).length > 0
    );
}
