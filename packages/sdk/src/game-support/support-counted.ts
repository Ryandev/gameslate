import type { GamePack } from '../pack/pack.js';
import type { GameCapability } from '../types.js';
import type { ReferenceEntry, ReferenceSection } from '../guide.js';
import type { ManualSection } from '../ref-manual.js';
import type { Features } from './support-features-schema.js';
import { APP_GIVES_IDS } from './support-features.js';

/*
 * The marks a pack alone can settle (docs/specs/game-support.md, SUPPORT-30 to 34; #1284 step 2):
 * what a player sees, counted. `yes` is at least 80% of the things of that kind, `partial` at least
 * 10%, `no` less. The count is the highest mark the pack supports: a record that claims more than
 * it fails the check or gets a note, one that claims less passes.
 */

export type CountedMark = 'yes' | 'partial' | 'no';

/** The share of things that makes a `yes`, and a `partial`, in tenths (integers: no rounding at the edge). */
const YES_TENTHS = 8;
const PARTIAL_TENTHS = 1;

/** The mark for `found` of `total` things; with none to count there is nothing to see: `no`. */
export function markForShare(found: number, total: number): CountedMark {
    if (total <= 0) return 'no';
    if (found * 10 >= total * YES_TENTHS) return 'yes';
    return found * 10 >= total * PARTIAL_TENTHS ? 'partial' : 'no';
}

/** What the count reads: the built pack and the facts of the sources that serve it. */
export interface CountInput {
    pack: Pick<GamePack, 'catalogue' | 'describeState'>;
    capabilities: readonly GameCapability[];
    /** whether the pack has timelines; absent when the pack's code can't be asked (a sandboxed one) */
    hasTimelines?: boolean | undefined;
}

export type CountedMarks = Partial<Record<string, CountedMark>>;

/** The ids compared today, as something or nothing, and now yes from partial too: a record that
 * claims more than the count finds fails the check naming the id. (`map.tilt3d`, the seventh, is
 * held to the map's geometry, not the pack.) The other counted ids give a note only. */
export const FAILING_IDS: readonly string[] = [
    'items.carried',
    'missions.main',
    'missions.side',
    'missions.collectibles',
    'missions.timeline',
    'chat.suggestions',
];

/** The ids whose count can only say "something is there" until the game's own totals are declared
 * (#1284 step 4): a record that marks them lower is not told it could mark more. */
const PRESENCE_ONLY: readonly string[] = [
    ...FAILING_IDS,
    'ref.onScreen',
    'ref.backstory',
    'ref.people',
    'ref.enemyFilters',
    'ref.storySoFar',
    'items.level',
    'chat.knowsYourGame',
];

type Catalogue = CountInput['pack']['catalogue'];

const present = (found: boolean): CountedMark => (found ? 'yes' : 'no');

const guideEntries = (cat: Catalogue): ReferenceEntry[] => [
    ...cat.reference.flatMap(s => s.entries),
    ...(cat.itemGuide ?? []),
];

const hasWords = (e: ReferenceEntry): boolean =>
    e.summary !== undefined || (e.notes?.length ?? 0) > 0 || (e.uses?.length ?? 0) > 0;

const manualSections = (cat: Catalogue, kind: ManualSection['kind']): ManualSection[] =>
    (cat.manual?.sections ?? []).filter(s => s.kind === kind);

const refSection = (cat: Catalogue, id: string): ReferenceSection | undefined =>
    cat.reference.find(s => s.id === id);

/** The Reference sections a manual section of this kind names, with the manual section itself. */
function sectionsOfKind(
    cat: Catalogue,
    kind: ManualSection['kind'],
): Array<{ manual: ManualSection; section: ReferenceSection }> {
    return manualSections(cat, kind).flatMap(manual => {
        if (!('ref' in manual)) return [];
        const ids =
            manual.kind === 'story' && manual.soFar ? [manual.ref, manual.soFar] : [manual.ref];
        return ids.flatMap(id => {
            const section = refSection(cat, id);
            return section ? [{ manual, section }] : [];
        });
    });
}

function itemsCarried(input: CountInput): CountedMark {
    const hasInventory = input.capabilities.includes('inventory');
    return present(input.pack.catalogue.items.length > 0 || hasInventory);
}

/* a source that only says `objectives` still passes, as it did before the count; step 4 asks more */
function mainMissions(input: CountInput): CountedMark {
    const cat = input.pack.catalogue;
    if (cat.missions.some(m => m.group !== 'side') || input.capabilities.includes('objectives'))
        return 'yes';
    /* the walkthrough's chapters stand in: the same screen paid twice, so half in every game */
    return cat.walkthrough ? 'partial' : 'no';
}

function suggestions(cat: Catalogue): CountedMark {
    if (cat.chips.length >= 3) return 'yes';
    return cat.chips.length > 0 ? 'partial' : 'no';
}

function countsShown(cat: Catalogue): CountedMark {
    const shown = new Set([
        ...cat.inventoryLayouts.flatMap(l => (l.kind === 'counters' ? l.counters : [])),
        ...(cat.counterRow ?? []).flatMap(c => (c.kind === 'count' ? [c.counter] : [])),
    ]);
    return markForShare(cat.counters.filter(c => shown.has(c.id)).length, cat.counters.length);
}

function levelShown(cat: Catalogue): CountedMark {
    const progress = cat.levelProgress;
    if (!progress) return 'no';
    return progress.level !== undefined ? 'yes' : 'partial';
}

/* the guide entry of each item, by item id */
function itemEntries(cat: Catalogue): Map<string, ReferenceEntry[]> {
    const byItem = new Map<string, ReferenceEntry[]>();
    for (const e of guideEntries(cat)) {
        if (e.item === undefined) continue;
        byItem.set(e.item, [...(byItem.get(e.item) ?? []), e]);
    }
    return byItem;
}

function itemMarks(cat: Catalogue): CountedMarks {
    const entries = itemEntries(cat);
    const total = cat.items.length;
    const count = (test: (item: Catalogue['items'][number], es: ReferenceEntry[]) => boolean) =>
        cat.items.filter(item => test(item, entries.get(item.id) ?? [])).length;
    const withPlace = cat.items.filter(
        item =>
            item.source !== undefined ||
            (entries.get(item.id) ?? []).some(
                e => e.where !== undefined || e.droppedBy !== undefined,
            ),
    );
    const onMap = withPlace.filter(item =>
        (entries.get(item.id) ?? []).some(e => e.pinId !== undefined || e.pins !== undefined),
    );
    return {
        'items.gamePictures': markForShare(
            count(item => item.icon !== undefined),
            total,
        ),
        'items.details': markForShare(
            count((_, es) => es.some(hasWords)),
            total,
        ),
        'items.whereToFind': markForShare(withPlace.length, total),
        /* of the things that say where they are: the others have no fixed place to open */
        'items.showOnMap': markForShare(onMap.length, withPlace.length),
    };
}

function missionMarks(cat: Catalogue): CountedMarks {
    const steps = (cat.walkthrough?.chapters ?? []).flatMap(c => c.steps);
    const rows = cat.missions.length + steps.length;
    const opened =
        cat.missions.filter(m => m.pins !== undefined).length +
        steps.filter(s => s.pinId !== undefined).length;
    return {
        'missions.walkthrough': markForShare(
            steps.filter(s => s.done !== undefined).length,
            steps.length,
        ),
        'missions.showOnMap': markForShare(opened, rows),
        'map.nextMarked': markForShare(
            steps.filter(s => s.pinId !== undefined).length,
            steps.length,
        ),
    };
}

/* every row of the controls pages, and those that name buttons on a pad the page says */
function controllerPicture(cat: Catalogue): CountedMark {
    const rows = sectionsOfKind(cat, 'controls').flatMap(s => controlRows(s.manual, s.section));
    return markForShare(rows.filter(Boolean).length, rows.length);
}

/* the rows of one controls page, each true when it names buttons on a pad the page says */
function controlRows(manual: ManualSection, section: ReferenceSection): boolean[] {
    const pagePad = 'pad' in manual ? manual.pad : undefined;
    return section.entries.flatMap(e => {
        const hasPad = (e.pad ?? section.pad ?? pagePad) !== undefined;
        return (e.rows ?? []).map(row => hasPad && (row.buttons?.length ?? 0) > 0);
    });
}

function moveButtons(cat: Catalogue): CountedMark {
    const entries = sectionsOfKind(cat, 'moves').flatMap(s => s.section.entries);
    const withButtons = entries.filter(
        e =>
            (e.sequence?.length ?? 0) > 0 || (e.rows ?? []).some(r => (r.buttons?.length ?? 0) > 0),
    );
    return markForShare(withButtons.length, entries.length);
}

function enemyFilters(cat: Catalogue): CountedMark {
    const filtered =
        (cat.actorNotes?.reference?.filters?.length ?? 0) > 0 ||
        cat.reference.some(s => (s.filters?.length ?? 0) > 0);
    return present(filtered);
}

function storySoFar(cat: Catalogue): CountedMark {
    const grown = manualSections(cat, 'story').flatMap(manual =>
        'soFar' in manual && manual.soFar !== undefined
            ? [refSection(cat, manual.soFar)?.entries ?? []]
            : [],
    );
    if (grown.length === 0) return 'no';
    /* a page whose entries wait for the save to reach them is the one that fills in */
    return grown.some(es => es.some(e => e.revealWhen !== undefined || e.when !== undefined))
        ? 'yes'
        : 'partial';
}

function fillsIn(cat: Catalogue): CountedMark {
    const entries = [...sectionsOfKind(cat, 'people'), ...sectionsOfKind(cat, 'story')].flatMap(
        ({ manual, section }) =>
            section.entries.map(
                e =>
                    e.revealWhen !== undefined ||
                    e.when !== undefined ||
                    section.when !== undefined ||
                    manual.revealWhen !== undefined,
            ),
    );
    return markForShare(entries.filter(Boolean).length, entries.length);
}

function knowsYourGame(input: CountInput): CountedMark {
    const cat = input.pack.catalogue;
    if (input.pack.describeState === undefined) return 'no';
    /* the place the app sends is the source's to know, not the pack's: not counted here */
    const sent = [cat.items.length > 0, cat.counters.length > 0, cat.walkthrough !== undefined];
    return sent.every(Boolean) ? 'yes' : 'partial';
}

function refMarks(cat: Catalogue): CountedMarks {
    const listed = (kind: ManualSection['kind']) =>
        present(sectionsOfKind(cat, kind).some(s => s.section.entries.length > 0));
    return {
        'ref.controllerPicture': controllerPicture(cat),
        /* what each part means has no total to count against yet: one callout is the most it can say */
        'ref.onScreen': present(
            manualSections(cat, 'onScreen').some(
                s => s.kind === 'onScreen' && s.callouts.length > 0,
            ),
        ),
        'ref.moveButtons': moveButtons(cat),
        'ref.enemyFilters': enemyFilters(cat),
        'ref.storySoFar': storySoFar(cat),
        'ref.backstory': listed('story'),
        'ref.people': listed('people'),
        'ref.fillsInAsYouPlay': fillsIn(cat),
    };
}

/**
 * The highest mark the pack alone supports, by feature id. Ids that need a built map's files, the
 * game's own totals or a look are not here. `chat.hints` is not either: its hints are a registry
 * file, not the pack. `map.rotate`, `map.follow` and `map.notes` are the app's: `yes`.
 */
export function countedMarks(input: CountInput): CountedMarks {
    const cat = input.pack.catalogue;
    const marks: CountedMarks = {
        ...Object.fromEntries(APP_GIVES_IDS.map(id => [id, 'yes'])),
        'items.carried': itemsCarried(input),
        'items.counts': countsShown(cat),
        'items.level': levelShown(cat),
        ...itemMarks(cat),
        'missions.main': mainMissions(input),
        'missions.side': present(cat.missions.some(m => m.group === 'side')),
        'missions.collectibles': present(cat.collectibles.length > 0),
        ...missionMarks(cat),
        ...refMarks(cat),
        'chat.knowsYourGame': knowsYourGame(input),
        'chat.suggestions': suggestions(cat),
    };
    if (input.hasTimelines !== undefined) marks['missions.timeline'] = present(input.hasTimelines);
    return marks;
}

const RANK: Record<CountedMark, number> = { no: 0, partial: 1, yes: 2 };

/**
 * A record's features against the count. A record that claims `yes` where the pack shows only
 * `partial` fails, naming the id, for the ids compared today (`FAILING_IDS`; one that claims
 * something where the pack has nothing is the code check's, and is said once there). Every other
 * difference, and every other id, is a note: the games' repos are not ready for more.
 */
export function compareWithCount(
    features: Features,
    counted: CountedMarks,
): { problems: string[]; notes: string[] } {
    const problems: string[] = [];
    const notes: string[] = [];
    for (const [id, mark] of Object.entries(counted)) {
        const state = features[id]?.state;
        if (mark === undefined || state === undefined || state === 'na') continue;
        const claimed = RANK[state];
        if (claimed > RANK[mark] && FAILING_IDS.includes(id)) {
            if (mark !== 'no')
                problems.push(`${id} is "${state}" but the pack shows only "${mark}"`);
        } else if (claimed > RANK[mark]) {
            notes.push(`${id} is "${state}" but the pack shows "${mark}"`);
        } else if (claimed < RANK[mark] && !PRESENCE_ONLY.includes(id)) {
            notes.push(`${id} is "${state}" but the pack shows "${mark}": it can be marked more`);
        }
    }
    return { problems, notes };
}
