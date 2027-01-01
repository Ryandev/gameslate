import type { Condition } from '../condition.js';
import { collectReferences } from '../condition.js';
import { duplicates } from '../arrays.js';
import { missionItemReferences } from './missions.js';
import { collectibleProblems } from './collectibles.js';
import { guideFactProblems, guideIdGroups, guideItemReferences, guideSections } from '../guide.js';
import { manualProblems, manualReachProblems } from '../ref-manual.js';
import { counterProblems } from '../counter-opens.js';
import { roomThingProblems } from '../map/room-things.js';
import type { Catalogue, CatalogueCounter, CatalogueSlot } from './catalogue-schema.js';

export * from './actor-filters.js';
export { catalogueFlagRefs } from './sites.js';
export * from './missions.js';
export * from './pin-categories.js';
export type CounterRole = NonNullable<CatalogueCounter['role']>;

/** Every item a slot can show: its own, or each stage of a chain. */
export const slotItemIds = (slot: CatalogueSlot): string[] => {
    if (typeof slot === 'string') return [slot];
    return 'chain' in slot ? slot.chain : [slot.id];
};

/** The item a slot is drawn as when nothing decides otherwise: a chain's first stage. */
export const slotItemId = (slot: CatalogueSlot): string => {
    if (typeof slot === 'string') return slot;
    return 'chain' in slot ? slot.chain[0] : slot.id;
};
/** the Ref section an actor-notes file is drawn as (QUEST-09) */
export type ActorNotesReference = NonNullable<NonNullable<Catalogue['actorNotes']>['reference']>;

interface KnownIds {
    items: Set<string>;
    counters: Set<string>;
    missions: Set<string>;
    flagSets: Set<string>;
    /** null: the pack declares no variants, so any variant name is allowed */
    variants: Set<string> | null;
}

export function knownIdsOf(cat: Catalogue): KnownIds {
    return {
        items: new Set(cat.items.map(i => i.id)),
        counters: new Set(cat.counters.map(c => c.id)),
        missions: new Set(cat.missions.map(m => m.id)),
        flagSets: new Set(cat.flagSets),
        variants: cat.variants ? new Set(cat.variants.map(v => v.id)) : null,
    };
}

/** What a condition outside the catalogue (a hint's `when`, CHAT-34) reads that `cat` lacks. */
export const conditionReferenceProblems = (cat: Catalogue, where: string, cond: Condition) =>
    checkConditionReferences(where, cond, knownIdsOf(cat));

export function checkConditionReferences(
    where: string,
    cond: Condition,
    known: KnownIds,
): string[] {
    const refs = collectReferences(cond);
    return [
        ...refs.items
            .filter(id => !known.items.has(id))
            .map(id => `${where}: unknown item "${id}"`),
        ...refs.counters
            .filter(id => !known.counters.has(id))
            .map(id => `${where}: unknown counter "${id}"`),
        ...refs.missions
            .filter(id => !known.missions.has(id))
            .map(id => `${where}: unknown mission "${id}"`),
        ...refs.flagSets
            .filter(id => !known.flagSets.has(id))
            .map(id => `${where}: undeclared flag set "${id}"`),
        ...refs.variants
            .filter(id => known.variants && !known.variants.has(id))
            .map(id => `${where}: undeclared variant "${id}"`),
    ];
}

/* Item guide entries may share an item only when every one of them has a `when`: the app takes the
 * first whose `when` holds (QUEST-47, QUEST-97). Each clashing item is listed twice, once as the
 * pair `duplicates` reports, however many entries name it. */
function itemGuideClashes(cat: Catalogue): string[] {
    const entries = (cat.itemGuide ?? []).flatMap(e =>
        e.item ? [{ item: e.item, when: e.when }] : [],
    );
    const shared = new Set(duplicates(entries.map(e => e.item)));
    return [...shared]
        .filter(item => entries.some(e => e.item === item && e.when === undefined))
        .flatMap(item => [item, item]);
}

export function checkDuplicateIds(cat: Catalogue): string[] {
    const groups: Array<[string, string[]]> = [
        ['item', cat.items.map(i => i.id)],
        ['counter', cat.counters.map(c => c.id)],
        ['mission', cat.missions.map(m => m.id)],
        ['collectible set', cat.collectibles.map(c => c.id)],
        [
            'reference section',
            [
                ...cat.reference.map(r => r.id),
                ...(cat.actorNotes?.reference ? [cat.actorNotes.reference.id] : []),
            ],
        ],
        ['item guide item', itemGuideClashes(cat)],
        ['chip', cat.chips.map(c => c.id)],
        ['pin rule', cat.pinRules.map(r => r.id)],
        ['variant', (cat.variants ?? []).map(v => v.id)],
        ...guideIdGroups(cat.walkthrough),
        [
            'counter row cell',
            (cat.counterRow ?? []).map(c => (c.kind === 'held' ? c.id : c.counter)),
        ],
    ];
    return groups.flatMap(([what, ids]) => duplicates(ids).map(d => `duplicate ${what} id "${d}"`));
}

/* every place a catalogue names a counter by id, with where it says so */
function counterReferences(cat: Catalogue): [string, string][] {
    const refs: [string, string | undefined][] = [
        ...cat.missions.map((m): [string, string | undefined] => [
            `mission ${m.id}.progress`,
            m.progress?.counter,
        ]),
        ...cat.collectibles.map((c): [string, string | undefined] => [
            `collectibles ${c.id}.counter`,
            c.counter,
        ]),
        ...cat.items.map((i): [string, string | undefined] => [`item ${i.id}.count`, i.count]),
        ...cat.counters.map((c): [string, string | undefined] => [
            `counter ${c.id}.max`,
            typeof c.max === 'string' ? c.max : undefined,
        ]),
        ...(['toNext', 'step', 'level'] as const).map((k): [string, string | undefined] => [
            `levelProgress.${k}`,
            cat.levelProgress?.[k],
        ]),
        ...(cat.counterRow ?? []).map((c): [string, string | undefined] => [
            'counter row',
            c.kind === 'count' ? c.counter : undefined,
        ]),
    ];
    return refs.flatMap(([where, id]) => (id === undefined ? [] : [[where, id]]));
}

export function checkStructure(cat: Catalogue, known: KnownIds): string[] {
    const problems = [
        ...counterReferences(cat)
            .filter(([, id]) => !known.counters.has(id))
            .map(([where, id]) => `${where}: unknown counter "${id}"`),
        ...[
            ...guideItemReferences(guideSections(cat.reference, cat.itemGuide), cat.walkthrough),
            ...missionItemReferences(cat.missions),
        ]
            .filter(([, id]) => !known.items.has(id))
            .map(([where, id]) => `${where}: unknown item "${id}"`),
    ];
    for (const e of (cat.itemGuide ?? []).filter(x => !x.item))
        problems.push(`itemGuide ${e.id}: names no item (a slot shows it by its item)`);
    for (const p of counterProblems(cat)) problems.push(p);
    const entries = guideSections(cat.reference, cat.itemGuide).flatMap(s => s.entries);
    for (const p of roomThingProblems(cat.roomThings, new Set(entries.map(e => e.id))))
        problems.push(p);
    for (const p of [
        ...collectibleProblems(cat, known.items),
        ...manualProblems(cat),
        ...manualReachProblems(cat),
    ])
        problems.push(p);
    for (const p of guideFactProblems(guideSections(cat.reference, cat.itemGuide)))
        problems.push(p);
    for (const layout of cat.inventoryLayouts) {
        const [ids, pool, noun] =
            layout.kind === 'slotGrid'
                ? [layout.slots.flatMap(slotItemIds), known.items, 'item']
                : [layout.counters, known.counters, 'counter'];
        for (const id of ids.filter(x => !pool.has(x)))
            problems.push(`layout ${layout.id}: unknown ${noun} "${id}"`);
        /* one item on several levels takes one slot, when: { any: [...] }; a chain's stages are
         * its own, in no other slot */
        if (layout.kind === 'slotGrid') {
            for (const id of duplicates(ids))
                problems.push(`layout ${layout.id}: duplicate slot "${id}"`);
        }
    }
    return problems;
}
