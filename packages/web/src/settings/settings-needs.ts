import type { PluginView } from '@gameslate/sdk';

/* What waits on the player in Settings' list ("Needs you", SETTINGS-168): only what the PC says
 * now, from the plugins it lists. Nothing here is made up: with no update, there is no item. */

export interface NeedItem {
    /** names this very thing: another version or another set is another key, so a dismissal
     * does not hide it (SETTINGS-168) */
    key: string;
    title: string;
    why: string;
    /** the page that fixes it */
    page: 'plugins' | 'updates' | 'games';
    /** a game's own page, when the fix is on it (its build button, SETTINGS-374) */
    game?: string;
    /** the next step's own words, the one solid red button (SETTINGS-344) */
    action: string;
}

/** The update a plugin waits on the player for, or null: the one found at its URL, else the
 * core's newer pin; neither when it installs itself or cannot be installed here. */
function waitingUpdate(p: PluginView): { version: string; wants: number } | null {
    const found = p.installed?.update;
    if (found && !found.automatic) return { version: found.version, wants: found.wants.length };
    const pin = p.installed?.index;
    if (!found && pin && pin.blocked === null)
        return { version: pin.version, wants: pin.wants.length };
    return null;
}

/** The items for these plugins: one "Review" for each update that wants a new permission, and
 * one "Install" for all the others together. */
export function needsOf(plugins: readonly PluginView[] | undefined): NeedItem[] {
    const review: NeedItem[] = [];
    const ready: string[] = [];
    for (const p of plugins ?? []) {
        const u = waitingUpdate(p);
        if (u === null) continue;
        if (u.wants > 0)
            review.push({
                key: `review:${p.id}@${u.version}`,
                title: `Review the ${p.name} update`,
                why: 'It wants to read something new',
                page: 'plugins',
                action: 'Review',
            });
        else ready.push(`${p.id}@${u.version}`);
    }
    if (ready.length === 0) return review;
    return [
        ...review,
        {
            key: `install:${ready.sort().join(',')}`,
            title: ready.length === 1 ? 'Install 1 update' : `Install ${ready.length} updates`,
            why: 'Ready when you are',
            page: 'plugins',
            action: 'Install',
        },
    ];
}

/* the key the Settings list has always kept them under (SETTINGS-345): a dismissal made before the
 * page was there stays one */
const STORE = 'gameslate.settings.dismissed';

/* the keys storage refused: kept here so a dismissal lasts until the page reloads */
let unsaved: ReadonlySet<string> = new Set();

/** The keys this device dismissed (a list in its own storage; nothing else is read from it). */
export function readDismissed(): ReadonlySet<string> {
    try {
        const raw: unknown = JSON.parse(window.localStorage.getItem(STORE) ?? '[]');
        const stored = Array.isArray(raw) ? raw.filter(k => typeof k === 'string') : [];
        return new Set([...stored, ...unsaved]);
    } catch {
        /* Recovered: unreadable storage reads as nothing dismissed, so every item shows again */
        return new Set(unsaved);
    }
}

/** The most keys kept, in memory and in storage alike: the newest. */
const MAX_DISMISSED = 200;

/** Keeps the newest keys, writes them, and returns what is kept (what the player keeps seeing is
 * what a reload will show, so memory is cut the same as storage). */
export function writeDismissed(keys: ReadonlySet<string>): ReadonlySet<string> {
    const kept = new Set([...keys].slice(-MAX_DISMISSED));
    try {
        window.localStorage.setItem(STORE, JSON.stringify([...kept]));
        unsaved = new Set();
    } catch {
        /* Recovered: storage is full or refused, so the dismissal lasts until the page reloads */
        unsaved = kept;
    }
    return kept;
}
