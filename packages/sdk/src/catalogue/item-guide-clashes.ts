import { duplicates } from '../arrays.js';
import type { Catalogue } from './catalogue.js';

/* Item guide entries may share an item only when every one of them has a `when`: the app takes the
 * first whose `when` holds (QUEST-47, QUEST-97). Each clashing item is listed twice, once as the
 * pair `duplicates` reports, however many entries name it. */
export function itemGuideClashes(cat: Catalogue): string[] {
    const entries = (cat.itemGuide ?? []).flatMap(e =>
        e.item ? [{ item: e.item, when: e.when }] : [],
    );
    const shared = new Set(duplicates(entries.map(e => e.item)));
    return [...shared]
        .filter(item => entries.some(e => e.item === item && e.when === undefined))
        .flatMap(item => [item, item]);
}
