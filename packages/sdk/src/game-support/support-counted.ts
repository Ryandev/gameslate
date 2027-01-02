import type { GamePack } from '../pack/pack.js';
import type { GameCapability } from '../types.js';
import type { ReferenceEntry, ReferenceSection } from '../guide.js';
import type { ManualSection } from '../ref-manual.js';
import type { Features } from './support-features-schema.js';
import { APP_GIVES_IDS } from './support-features.js';
import { slotItemIds } from '../catalogue/catalogue.js';
import { reachableListIds } from '../counter-opens.js';
import { collectReferences, evaluate, type Condition } from '../condition.js';
import { resolveNamedConditions } from '../catalogue/resolve-named-conditions.js';
import type { GameState } from '../types.js';
import { STATE_LIMITS } from '../state/state-limits.js';
import { markForShare, type CountedMark } from './counted-mark.js';

/*
 * The marks a pack alone can settle (docs/specs/game-support.md, SUPPORT-38 to 41; #1284 step 2):
 * what a player sees, counted. `yes` is at least 80% of the things of that kind, `partial` at least
 * 10%, `no` less. The count is the highest mark the pack supports: a record that claims more than
 * it fails the check or gets a note, one that claims less passes.
 */

export { markForShare, type CountedMark };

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

/* The least a text must hold to be something to read: a word or two raises nothing. Chosen by the
 * lead's review (8374): a count that "ok" or "Hi" can raise is one that can be gamed. */
const MIN_SUMMARY_CHARS = 15;
const MIN_PLACE_CHARS = 8;
const MIN_QUESTION_CHARS = 10;

const longEnough = (text: string | undefined, least: number): boolean =>
    text !== undefined && text.trim().length >= least;

const guideEntries = (cat: Catalogue): ReferenceEntry[] => [
    ...cat.reference.flatMap(s => s.entries),
    ...(cat.itemGuide ?? []),
];

const hasWords = (e: ReferenceEntry): boolean =>
    [e.summary, ...(e.notes ?? []), ...(e.uses ?? [])].some(t => longEnough(t, MIN_SUMMARY_CHARS));

/** A save with nothing in it: what a condition on a new game's first screen sees. */
const EMPTY_STATE: GameState = {
    phase: 'in_stage',
    provenance: { source: 'save', asOf: 0 },
    locationId: '',
    position: null,
    inventory: [],
    counters: {},
    flagSets: {},
    objectives: {},
    flags: {},
};

/* A condition not met on an empty save keeps the thing back. A new save reads a counter it names
 * as 0 and a flag as false, so each one the condition names is given that value here; anything
 * else unknown (a flag set, a mission) counts as unmet, as the app reads a set no state streamed
 * (TEMPLATE-24). The full count's hidden count asks this (SUPPORT-50). */
const notMetOnState = (cond: Condition, withSets: boolean): boolean => {
    const refs = collectReferences(cond);
    const zeroSets = withSets ? refs.flagSets : [];
    const state: GameState = {
        ...EMPTY_STATE,
        counters: Object.fromEntries(refs.counters.map(id => [id, 0])),
        flags: Object.fromEntries(refs.flags.map(id => [id, false])),
        flagSets: Object.fromEntries(
            zeroSets.map(id => [id, new Array<number>(STATE_LIMITS.flagSetBytes).fill(0)]),
        ),
    };
    return evaluate(cond, state) !== 'met';
};

export const notMetWhenEmpty = (cond: Condition | undefined): boolean =>
    cond !== undefined && notMetOnState(cond, false);

/* Whether an entry waits for a new save, which also reads each flag set it names as all unset
 * (SUPPORT-60): only the question of what fills in, never the full count's. */
export const notMetOnNewSave = (cond: Condition | undefined): boolean =>
    cond !== undefined && notMetOnState(cond, true);

/** Whether an entry of this page is drawn only once the save reaches it. */
const waits = (
    e: ReferenceEntry,
    section: ReferenceSection,
    manual: ManualSection | undefined,
): boolean =>
    notMetOnNewSave(e.revealWhen) ||
    notMetOnNewSave(e.when) ||
    notMetOnNewSave(section.when) ||
    notMetOnNewSave(manual?.revealWhen) ||
    notMetOnNewSave(manual?.when);

const manualSections = (cat: Catalogue, kind: ManualSection['kind']): ManualSection[] =>
    (cat.manual?.sections ?? []).filter(s => s.kind === kind);

const refSection = (cat: Catalogue, id: string): ReferenceSection | undefined =>
    cat.reference.find(s => s.id === id);

/** The Reference sections a manual section of this kind names, with the manual section itself. */
function sectionsOfKind(
    cat: Catalogue,
    kind: ManualSection['kind'],
): Array<{ manual: ManualSection; section: ReferenceSection; soFar: boolean }> {
    return manualSections(cat, kind).flatMap(manual => {
        if (!('ref' in manual)) return [];
        const pages = [{ id: manual.ref, soFar: false }];
        if (manual.kind === 'story' && manual.soFar) pages.push({ id: manual.soFar, soFar: true });
        return pages.flatMap(({ id, soFar }) => {
            const section = refSection(cat, id);
            return section ? [{ manual, section, soFar }] : [];
        });
    });
}

function itemsCarried(input: CountInput): CountedMark {
    const hasInventory = input.capabilities.includes('inventory');
    return present(input.pack.catalogue.items.length > 0 || hasInventory);
}

/* Main missions are `yes`. A walkthrough with no missions is a half in every game, and a source
 * that only says `objectives` is a half at most: it has no mission to read in the panel. */
function mainMissions(input: CountInput): CountedMark {
    const cat = input.pack.catalogue;
    if (cat.missions.some(m => m.group !== 'side')) return 'yes';
    return cat.walkthrough || input.capabilities.includes('objectives') ? 'partial' : 'no';
}

/* three different questions of some length: two that read the same are one */
function suggestions(cat: Catalogue): CountedMark {
    const asked = new Set(
        cat.chips
            .filter(c => longEnough(c.prompt, MIN_QUESTION_CHARS))
            .map(c => c.prompt.trim().toLowerCase()),
    );
    if (asked.size >= 3) return 'yes';
    return asked.size > 0 ? 'partial' : 'no';
}

/** The counters the Inventory panel draws: in a layout or the top row, as a slot's count, by the
 * level progress, or as the maximum another one is drawn against. */
function shownCounters(cat: Catalogue): Set<string> {
    const inGrid = new Set(
        cat.inventoryLayouts.flatMap(l =>
            l.kind === 'slotGrid' ? l.slots.flatMap(slotItemIds) : [],
        ),
    );
    const shown = new Set<string>([
        ...cat.inventoryLayouts.flatMap(l => (l.kind === 'counters' ? l.counters : [])),
        ...(cat.counterRow ?? []).flatMap(c => (c.kind === 'count' ? [c.counter] : [])),
        ...cat.items.flatMap(i => (i.count !== undefined && inGrid.has(i.id) ? [i.count] : [])),
        ...Object.values(cat.levelProgress ?? {}),
    ]);
    for (const c of cat.counters) {
        if (shown.has(c.id) && typeof c.max === 'string') shown.add(c.max);
    }
    return shown;
}

const isVital = (role: string | undefined): boolean => role === 'health' || role === 'magic';

/* the bar is drawn only against a maximum above 0, or one a counter gives (`vitalsFor`, web) */
const hasMaximum = ({ max }: Catalogue['counters'][number], cat: Catalogue): boolean =>
    typeof max === 'string' ? cat.counters.some(other => other.id === max) : (max ?? 0) > 0;

function countsShown(cat: Catalogue): CountedMark {
    const shown = shownCounters(cat);
    /* the vitals bar draws a health or magic counter with a maximum whatever the layouts hold (SUPPORT-59) */
    const isShown = (counter: Catalogue['counters'][number]) =>
        shown.has(counter.id) || (isVital(counter.role) && hasMaximum(counter, cat));
    return markForShare(cat.counters.filter(isShown).length, cat.counters.length);
}

const LEVEL_LABEL = /\b(level|lvl?)\b/i;

/* a level drawn as a counter says only what its label does: a half at most, never a yes (a label
 * can't show what the next level needs; only `levelProgress` does) */
function levelShown(cat: Catalogue): CountedMark {
    const progress = cat.levelProgress;
    if (progress) return progress.level !== undefined ? 'yes' : 'partial';
    const shown = shownCounters(cat);
    const labels = cat.counters.filter(c => shown.has(c.id)).map(c => c.label);
    return labels.some(l => LEVEL_LABEL.test(l)) ? 'partial' : 'no';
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
    const hasPin = (e: ReferenceEntry) => e.pinId !== undefined || e.pins !== undefined;
    const withPlace = cat.items.filter(
        item =>
            longEnough(item.source, MIN_PLACE_CHARS) ||
            (entries.get(item.id) ?? []).some(
                e =>
                    longEnough(e.where, MIN_PLACE_CHARS) ||
                    longEnough(e.droppedBy, MIN_PLACE_CHARS) ||
                    hasPin(e),
            ),
    );
    const onMap = withPlace.filter(item => (entries.get(item.id) ?? []).some(hasPin));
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

/* The controls pages: a manual's, or with none (the app then draws the Reference as it is) the
 * sections that name a pad, which is how the app knows to draw one. */
function controlPages(
    cat: Catalogue,
): Array<{ section: ReferenceSection; pagePad: string | undefined }> {
    if (cat.manual !== undefined) {
        return sectionsOfKind(cat, 'controls').map(({ manual, section }) => ({
            section,
            pagePad: 'pad' in manual ? manual.pad : undefined,
        }));
    }
    return cat.reference
        .filter(s => s.pad !== undefined || s.entries.some(e => e.pad !== undefined))
        .map(section => ({ section, pagePad: undefined }));
}

/* every row of the controls pages, and those that name buttons on a pad the page says */
function controllerPicture(cat: Catalogue): CountedMark {
    const rows = controlPages(cat).flatMap(({ section, pagePad }) =>
        section.entries.flatMap(e => {
            const hasPad = (e.pad ?? section.pad ?? pagePad) !== undefined;
            return (e.rows ?? []).map(row => hasPad && (row.buttons?.length ?? 0) > 0);
        }),
    );
    return markForShare(rows.filter(Boolean).length, rows.length);
}

const namesButtons = ({ sequence, rows }: ReferenceEntry): boolean =>
    (sequence?.length ?? 0) > 0 || (rows ?? []).some(row => (row.buttons?.length ?? 0) > 0);

/* Where a game has a moves page, the moves are what is counted, and from the controls pages only the
 * entries that name buttons, each a move with its buttons; plain text there is not counted against
 * (SUPPORT-58). With no moves page the controls entries are all there is, each counted, and it is a
 * half at most, never a yes. */
function moveButtons(cat: Catalogue): CountedMark {
    const moves = sectionsOfKind(cat, 'moves').flatMap(page => page.section.entries);
    const controls = sectionsOfKind(cat, 'controls')
        .flatMap(page => page.section.entries)
        .filter(entry => !moves.includes(entry));
    const entries = moves.length === 0 ? controls : [...moves, ...controls.filter(namesButtons)];
    const share = markForShare(entries.filter(namesButtons).length, entries.length);
    return moves.length === 0 && share === 'yes' ? 'partial' : share;
}

/* only the enemies' page has filters that mean enemies: a section's own could be on any page */
function enemyFilters(cat: Catalogue): CountedMark {
    return present((cat.actorNotes?.reference?.filters?.length ?? 0) > 0);
}

/* A person is an entry with a portrait: a people page also holds enemies, bosses and how to play,
 * which the page's kind cannot tell from a person (a total of people waits for step 4). */
const isPerson = (e: ReferenceEntry): boolean => e.icon !== undefined;

/* The schema has no mark for a how-to-play page: it is told by a manual section's title, or its
 * Reference section's id or title, that begins with how to play; never by an entry's, and never by a
 * title that has the words elsewhere (SUPPORT-57). */
const HOW_TO_PLAY = /^how([-_ ]?to[-_ ]?play)?$|^how[-_ ]?to[-_ ]?play\b/i;
const isHowToPlayPage = ({
    manual,
    section,
}: {
    manual: ManualSection;
    section: ReferenceSection;
}): boolean => [manual.title, section.id, section.title].some(title => HOW_TO_PLAY.test(title));

/* the people pages that are not the how-to-play page */
const peoplePages = (cat: Catalogue) =>
    sectionsOfKind(cat, 'people').filter(page => !isHowToPlayPage(page));

/* A people page with no portrait on any entry can't be told from one with no people: not counted. */
function peopleMark(cat: Catalogue): CountedMark | undefined {
    const entries = peoplePages(cat).flatMap(page => page.section.entries);
    if (entries.some(isPerson)) return 'yes';
    return entries.length > 0 ? undefined : 'no';
}

function storySoFar(cat: Catalogue): CountedMark {
    const grown = sectionsOfKind(cat, 'story').filter(s => s.soFar);
    if (grown.length === 0) return 'no';
    /* a page whose entries wait for the save to reach them is the one that fills in */
    return grown.some(({ manual, section }) => section.entries.some(e => waits(e, section, manual)))
        ? 'yes'
        : 'partial';
}

/* the people and the story so far wait for the save; the backstory never does, and the enemies'
 * page of actorNotes waits unless the manual names every one (QUEST-14) */
function fillsIn(cat: Catalogue): CountedMark {
    const pages = [
        ...peoplePages(cat).map(({ manual, section }) => ({
            manual,
            section,
            entries: section.entries,
        })),
        ...sectionsOfKind(cat, 'story')
            .filter(s => s.soFar)
            .map(({ manual, section }) => ({ manual, section, entries: section.entries })),
    ];
    const entries = pages.flatMap(p => p.entries.map(e => waits(e, p.section, p.manual)));
    const share = markForShare(entries.filter(Boolean).length, entries.length);
    const enemiesWait =
        cat.actorNotes?.reference !== undefined && cat.actorNotes.reference.namesSafe !== true;
    return share === 'no' && enemiesWait ? 'partial' : share;
}

function knowsYourGame(input: CountInput): CountedMark {
    const cat = input.pack.catalogue;
    if (input.pack.describeState === undefined) return 'no';
    /* the place the app sends is the source's to know, not the pack's: not counted here */
    const sent = [cat.items.length > 0, cat.counters.length > 0, cat.walkthrough !== undefined];
    return sent.every(Boolean) ? 'yes' : 'partial';
}

function refMarks(cat: Catalogue): CountedMarks {
    const base: CountedMarks = {
        'ref.controllerPicture': controllerPicture(cat),
        /* what each part means has no total to count against yet: one callout is the most it can say */
        'ref.onScreen': present(
            manualSections(cat, 'onScreen').some(
                s => s.kind === 'onScreen' && s.callouts.length > 0,
            ),
        ),
        'ref.enemyFilters': enemyFilters(cat),
    };
    /* With no manual the app draws the Reference as it is, and a section's kind is not known: the
     * ids that read the kind are left out, as `missions.timeline` is (the lead's review, 8374). */
    if (cat.manual === undefined) return base;
    const people = peopleMark(cat);
    return {
        ...base,
        'ref.moveButtons': moveButtons(cat),
        'ref.storySoFar': storySoFar(cat),
        'ref.backstory': present(
            sectionsOfKind(cat, 'story').some(s => !s.soFar && s.section.entries.length > 0),
        ),
        ...(people !== undefined ? { 'ref.people': people } : {}),
        'ref.fillsInAsYouPlay': fillsIn(cat),
    };
}

const NEEDS_PAGE_KIND = [
    'ref.moveButtons',
    'ref.storySoFar',
    'ref.backstory',
    'ref.people',
    'ref.fillsInAsYouPlay',
];

/**
 * The ids the count leaves out of this game that its record answers as more than `no`, with why,
 * one line for each reason (SUPPORT-61): nothing is compared for them, and the output says so.
 */
export function notChecked(
    cat: Catalogue,
    features: Features,
): Array<{ ids: string[]; why: string }> {
    const answered = (ids: string[]) =>
        ids.filter(id => {
            const state = features[id]?.state;
            return state !== undefined && state !== 'no' && state !== 'na';
        });
    const reasons =
        cat.manual === undefined
            ? [
                  {
                      ids: NEEDS_PAGE_KIND,
                      why: 'the game has no manual, so its pages are not known by their kind',
                  },
              ]
            : [
                  {
                      ids: peopleMark(cat) === undefined ? ['ref.people'] : [],
                      why: 'no entry of its people pages has a portrait, so a person cannot be told from an enemy or a rule',
                  },
              ];
    return reasons
        .map(({ ids, why }) => ({ ids: answered(ids), why }))
        .filter(({ ids }) => ids.length > 0);
}

export const notCheckedLines = (cat: Catalogue, features: Features): string[] =>
    notChecked(cat, features).map(({ ids, why }) => `not checked, ${why}: ${ids.join(', ')}`);

/**
 * The highest mark the pack alone supports, by feature id. Ids that need a built map's files, the
 * game's own totals or a look are not here. `chat.hints` is not either: its hints are a registry
 * file, not the pack. `map.follow` and `map.notes` are the app's: `yes`.
 */
export function countedMarks(input: CountInput): CountedMarks {
    /* a pack's `{ ref }` conditions are named ones: resolved once, before anything is evaluated */
    const cat = resolveNamedConditions(input.pack.catalogue);
    const marks: CountedMarks = {
        ...Object.fromEntries(APP_GIVES_IDS.map(id => [id, 'yes'])),
        'items.carried': itemsCarried(input),
        'items.counts': countsShown(cat),
        'items.level': levelShown(cat),
        ...itemMarks(cat),
        'missions.main': mainMissions(input),
        'missions.side': present(cat.missions.some(m => m.group === 'side')),
        'missions.collectibles': present(reachableListIds(cat).size > 0),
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
 * difference, and every other id, is a note: the games' repos are not ready for more. An id the record
 * is held to (`isHeld`: one that answers the full list) fails when it claims more than the pack shows.
 */
export function compareWithCount(
    features: Features,
    counted: CountedMarks,
    isHeld: (id: string) => boolean = () => false,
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
            (isHeld(id) ? problems : notes).push(
                `${id} is "${state}" but the pack shows "${mark}"`,
            );
        } else if (claimed < RANK[mark] && !PRESENCE_ONLY.includes(id)) {
            notes.push(`${id} is "${state}" but the pack shows "${mark}": it can be marked more`);
        }
    }
    return { problems, notes };
}
