import { z } from 'zod';
import { collectReferences, PackConditionSchema, type Condition } from '../condition.js';
import { duplicates } from '../arrays.js';
import { CatalogueIdSchema } from './id.js';
import {
    checkMissions,
    missionItemReferences,
    MissionSchema,
    MissionSectionSchema,
} from './missions.js';
import { PinCategorySchema, PinRuleSchema } from './pin-categories.js';
import { conditionSites } from './sites.js';
import { resolveNamedConditionsOf } from './resolve-named-conditions.js';
import { actorFilterDeclarationProblems, actorFilterSites } from './actor-filters.js';
import { ActorFiltersSchema } from './actor-filters.js';

export * from './actor-filters.js';
import { collectibleProblems } from './collectibles.js';
import {
    guideFactProblems,
    guideIdGroups,
    guideItemReferences,
    guideSections,
    ReferenceEntrySchema,
    ReferenceSectionSchema,
    WalkthroughSchema,
} from '../guide.js';
import { ManualSchema, manualProblems, manualReachProblems } from '../ref-manual.js';
import { FactLabelsSchema, RewardSchema } from '../facts.js';
import { counterProblems } from '../counter-opens.js';
import { MapCellIdSchema } from '../registry.js';
import { RoomThingKindSchema, roomThingProblems } from '../map/room-things.js';

/*
 * A pack's catalogue: the static, declarative half of the game contract
 * (.claude/rules/game-packs.md). Every status in it is a Condition; the UI renders it without
 * knowing which game it is.
 */

export { CatalogueIdSchema };
export { catalogueFlagRefs } from './sites.js';
export * from './missions.js';
export * from './pin-categories.js';
const Id = CatalogueIdSchema;

export const ItemSchema = z
    .object({
        id: Id,
        label: z.string().min(1),
        /** local-assets icon id (`/local-assets/<game>/icons/<icon>.<png|webp>`) */
        icon: z.string().optional(),
        category: z.string().optional(),
        /** short text for slot fallbacks when no icon is extracted */
        short: z.string().optional(),
        /** where/how it's obtained, spoiler-light */
        source: z.string().optional(),
        /** a counter holding how many the player holds (potions in a pouch): its slot shows ×N */
        count: Id.optional(),
        /** safe to name before it's found once this holds (SPOILERS-06, sdk 0.6.0) */
        revealWhen: PackConditionSchema.optional(),
    })
    .strict();
export type CatalogueItem = z.infer<typeof ItemSchema>;

export const CounterSchema = z
    .object({
        id: Id,
        label: z.string().min(1),
        icon: z.string().optional(),
        /** fixed maximum, or another counter id holding it */
        max: z.union([z.number(), Id]).optional(),
        /** values → display text (e.g. wallet tier 0/1/2 → 99/200/500) */
        display: z.record(z.string(), z.string()).optional(),
        /** what core features know it as: the AI's health and magic, the "no small key" chip */
        role: z.enum(['health', 'magic', 'armor', 'keys']).optional(),
        /** `percent`: a 0..max bar (max defaults to 1), shown as a percentage. `duration`: whole
         * milliseconds, shown as 1'23"456 (also in chips); `playtime`: whole milliseconds of time
         * played, shown without them, 8m 31s, then 2h 24m 58s (ITEMS-99, sdk 0.48.0); any other
         * value reads as unknown, and `display` doesn't apply */
        format: z.enum(['number', 'percent', 'duration', 'playtime']).optional(),
        /** a `percent`'s digits after the point, as the game shows it ("200.6%" is 1); none by
         * default (ITEMS-37, sdk 0.7.0) */
        decimals: z.number().int().min(0).max(3).optional(),
        /** its card is safe to show at spoiler levels 1 and 2 once this holds, or once its value
         * is above nought (SPOILERS-18, sdk 0.6.0) */
        revealWhen: PackConditionSchema.optional(),
        /** the checklist a tap on its card opens, besides the set naming it as its `counter`:
         * several counts may open one list (rooms explored, rooms here and the map's percentage
         * all open the rooms; ITEMS-41, design rule 12, sdk 0.8.0) */
        opens: z.object({ checklist: Id }).strict().optional(),
        /** a quantity held (hearts, ammo, money, a level, a meter) or where the player stands now
         * (a race's place and lap, a board's turn), not progress toward a whole: it opens nothing,
         * and `progressCountProblems` doesn't ask it to (ITEMS-42, sdk 0.8.0) */
        amount: z.literal(true).optional(),
    })
    .strict();
export type CatalogueCounter = z.infer<typeof CounterSchema>;
export type CounterRole = NonNullable<CatalogueCounter['role']>;

/**
 * How far the player is from the next level, by counters the pack names (the core fixes no ids):
 * `toNext` is what is left to the next level (0 at the cap), `step` the size of the current
 * level's step (absent: the amount left is text only), `level` the level now ("320 to level 14").
 * Shown as read, never clamped.
 */
export const LevelProgressSchema = z
    .object({
        toNext: Id,
        step: Id.optional(),
        level: Id.optional(),
    })
    .strict();
export type LevelProgress = z.infer<typeof LevelProgressSchema>;

/** A variant of the game the decoder can report (`state.variant`). */
export const VariantSchema = z
    .object({
        id: Id,
        label: z.string().min(1),
        /** item locations are randomised: curated hints and item-based objective checks don't hold */
        shuffled: z.boolean().optional(),
    })
    .strict();

/**
 * A slot grid's slot: an item id, one drawn only where `when` holds (a per-level item), or an
 * upgrade chain (sdk 0.5.12).
 */
export const SlotSchema = z.union([
    Id,
    z
        .object({
            id: Id,
            /** unmet: the slot isn't drawn (no dead cell); unknown: drawn, not tracked */
            when: PackConditionSchema,
        })
        .strict(),
    z
        .object({
            /**
             * One slot for items that replace each other, first to last (Picto Box → Deluxe Picto
             * Box, a wallet's sizes): the latest one held is drawn, the first missing when none
             * is (`layoutSlotViews`).
             */
            chain: z.array(Id).nonempty(),
        })
        .strict(),
]);
export type CatalogueSlot = z.infer<typeof SlotSchema>;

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

export const LayoutSchema = z.discriminatedUnion('kind', [
    z
        .object({
            kind: z.literal('slotGrid'),
            id: Id,
            title: z.string(),
            columns: z.number().int().min(1).max(12),
            /** item ids in display order */
            slots: z.array(SlotSchema).min(1),
            /**
             * `one`: the slots are choices, one of them current (the golfer on the tee, the pilot
             * racing), not a collection: no count, the others drawn plain rather than missing,
             * the held one marked as chosen. Needs a core on sdk >= 0.4.4.
             */
            pick: z.literal('one').optional(),
            /**
             * `false`: the grid has no total (what is in hand, not a set to fill), so its heading
             * shows no "2/2"; the slots are drawn as they are (ITEMS-81). Needs sdk 0.40.0.
             */
            count: z.literal(false).optional(),
            /** the layout is safe to show before anything in it is held once this holds: until
             * then a "?" at spoiler level 2 and left out at level 1, count and all (SPOILERS-18,
             * sdk 0.6.0) */
            revealWhen: PackConditionSchema.optional(),
        })
        .strict(),
    z
        .object({
            kind: z.literal('counters'),
            id: Id,
            title: z.string(),
            counters: z.array(Id).min(1),
            /** leave out a counter the state doesn't have rather than show it as unknown (per-player
             * counters a one-player game has no value for); a layout left empty is left out. A
             * counter the decoder failed to read is hidden too, so use it only where absence means
             * "doesn't apply" */
            hideMissing: z.boolean().optional(),
            /** the layout is safe to show before anything in it is held once this holds: until
             * then a "?" at spoiler level 2 and left out at level 1, count and all (SPOILERS-18,
             * sdk 0.6.0) */
            revealWhen: PackConditionSchema.optional(),
        })
        .strict(),
]);
export type CatalogueLayout = z.infer<typeof LayoutSchema>;

/**
 * A cell of the Inventory panel's top row ("Key & token counters"). A cell whose value the state
 * doesn't have (the counter unread, the condition unknown) is left out of the row.
 */
export const CounterRowCellSchema = z.discriminatedUnion('kind', [
    z
        .object({
            kind: z.literal('count'),
            /** the counter shown, two digits and muted at zero; its icon is the counter's */
            counter: Id,
            /** the cell's label when it isn't the counter's ("Small Key" for "Small Keys") */
            label: z.string().min(1).optional(),
        })
        .strict(),
    z
        .object({
            kind: z.literal('held'),
            id: Id,
            label: z.string().min(1),
            icon: z.string().optional(),
            /** met: "Yes"; unmet: "—", muted */
            held: PackConditionSchema,
        })
        .strict(),
]);
export type CounterRowCell = z.infer<typeof CounterRowCellSchema>;

export const CollectibleEntrySchema = z
    .object({
        id: z.string().min(1),
        name: z.string().min(1),
        /** the item the row is about, when its id is not the item's (ITEMS-107) */
        item: z.string().min(1).optional(),
        /** location id (registry) and a display name for grouping */
        locationId: z.string().optional(),
        locationName: z.string().optional(),
        /** absent = this entry's state isn't tracked (shown as "not tracked", never "missing") */
        collectedBy: PackConditionSchema.optional(),
        /** alternatives, each a list of requirements: [["Child", "a weapon", "at night"]] */
        needs: z.array(z.array(z.string())).optional(),
        /** map pin to wayfind to, when one exists */
        pinId: z.string().optional(),
        /** where it is and how to get it, in a sentence (sdk 0.5.14); what it gives goes in `reward` */
        where: z.string().min(1).optional(),
        /** what getting it gives beyond the thing itself ("A larger ammo pouch"), its own labelled line
         * after Where and Needs (ITEMS-32, sdk 0.5.15); or tiers, one a line (ITEMS-35, sdk 0.5.16) */
        reward: RewardSchema.optional(),
        /** items it takes, by catalogue id, each shown held or not as Ref's needs are (0.5.14) */
        needItems: z.array(z.string().min(1)).optional(),
        /** its picture, an icon the player's assets build: greyed until collected (0.5.14) */
        icon: z.string().min(1).optional(),
        /** safe to name before it's collected once this holds (SPOILERS-06, sdk 0.6.0) */
        revealWhen: PackConditionSchema.optional(),
        /** the row belongs to the list only while this holds (a second castle's rooms once it
         * opens): unmet, it is left out and not counted; unknown, it is drawn not tracked
         * (ITEMS-43, sdk 0.8.0) */
        when: PackConditionSchema.optional(),
        /** the map cell it is (a cell id its place's drawings tag, `data-cell`): a list of places
         * on the map. Map Options' "<title> left" marks it while it's left, and its row opens the
         * map on it (MAP-29, MAP-30, sdk 0.10.0) */
        mapCell: MapCellIdSchema.optional(),
        /** the list the row opens, as a counter's `opens` does (ITEMS-85): a row that says "13 from
         * Pieces of Heart" leads to that list. A plugin using it requires the sdk that carries it */
        opens: z.object({ checklist: Id }).strict().optional(),
    })
    .strict();
export type CollectibleEntry = z.infer<typeof CollectibleEntrySchema>;

export const CollectibleSetSchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        /** singular noun for prompts ("Gold Skulltula") */
        noun: z.string().min(1),
        icon: z.string().optional(),
        /** counter that totals the set (opens the checklist from Inventory) */
        counter: Id.optional(),
        /** entries declared here… */
        entries: z.array(CollectibleEntrySchema).optional(),
        /** …or loaded at runtime from a locally generated file (`local-assets/<game>/<file>`) */
        localSource: z.object({ file: z.string(), key: z.string() }).strict().optional(),
        /** the set (its counter card, its checklist) is safe to show once this holds, or once one
         * of it is collected (SPOILERS-18, sdk 0.6.0) */
        revealWhen: PackConditionSchema.optional(),
        /** `left`: a list of hundreds (a castle's rooms) lists only what's left, each place's
         * found counted in its heading, and below spoiler level 3 what it keeps back is one count,
         * not a "?" each (ITEMS-44, sdk 0.8.0). `all`, the default: every row */
        rows: z.enum(['all', 'left']).optional(),
        /** the set's names are no spoiler: named at every level, gate nothing (ITEMS-64, QUEST-14) */
        namesSafe: z.boolean().optional(),
        /** whose words the rows' facts stand under: `quest` (default) or `thing` (ITEMS-105) */
        factLabels: FactLabelsSchema.optional(),
    })
    .strict();
export type CollectibleSet = z.infer<typeof CollectibleSetSchema>;

export const ChipSchema = z
    .object({
        id: Id,
        label: z.string().min(1),
        prompt: z.string().min(1),
        when: PackConditionSchema.optional(),
        /**
         * Below spoiler level 3 the chip is offered only once this holds, so a chip may name
         * what this reveal keeps back (SPOILERS-26, sdk 0.7.0).
         */
        revealWhen: PackConditionSchema.optional(),
    })
    .strict();
export type CatalogueChip = z.infer<typeof ChipSchema>;

export const CatalogueSchema = z
    .object({
        items: z.array(ItemSchema),
        counters: z.array(CounterSchema),
        /** flag sets the pack's decoder streams (bit and byte conditions may only reference these) */
        flagSets: z.array(Id),
        /** named conditions: a chain written once, used by `{ ref: '<name>' }` anywhere a
         * condition goes, evaluated once per state (NAMEDCOND-01; a plugin that uses it needs the sdk release that carries it) */
        conditions: z.record(Id, PackConditionSchema).optional(),
        inventoryLayouts: z.array(LayoutSchema),
        /** the Inventory panel's top row of key and token counts, in order (sdk 0.3.36) */
        counterRow: z.array(CounterRowCellSchema).optional(),
        /** the counters that say how far the next level is on the Map: "320 to level 14"
         * (MAP-116, sdk 0.33.0) */
        levelProgress: LevelProgressSchema.optional(),
        missions: z.array(MissionSchema),
        /** a note per mission section, shown once under the section's title (sdk 0.4.5), and the
         * section's reveal (SPOILERS-29, sdk 0.7.5) */
        missionSections: z.array(MissionSectionSchema).optional(),
        collectibles: z.array(CollectibleSetSchema),
        reference: z.array(ReferenceSectionSchema),
        manual: ManualSchema.optional(),
        /** each item's guide entry (what it does, where it is, needs, pin), shown when its inventory
         * slot is tapped rather than as a Reference section: the slot already shows the item */
        itemGuide: z.array(ReferenceEntrySchema).optional(),
        /** chapters of short steps, crossed off from the save (sdk 0.4.1) */
        walkthrough: WalkthroughSchema.optional(),
        chips: z.array(ChipSchema),
        pinRules: z.array(PinRuleSchema),
        /** pin categories the map's options let the player filter; pins name theirs */
        pinCategories: z.array(PinCategorySchema).optional(),
        /** the variants `state.variant` may name (vanilla, master quest, randomizer, …) */
        variants: z.array(VariantSchema).optional(),
        /** the kinds of thing to use in a room (a switch, the block it raises), which a built map's
         * floors place by id (`things`), for the player's AI (CHAT-20, sdk 0.58.0) */
        roomThings: z.array(RoomThingKindSchema).max(200).optional(),
        /**
         * A locally generated file (`local-assets/<game>/<file>`) naming map pins, by location
         * and pin id: `{ locations: { <locationId>: { <pinId>: { name, needs? } } } }`. A pin's
         * card and the AI take its `name` as the title (sdk 0.4.0).
         */
        pinNotes: z
            .object({ file: z.string().min(1) })
            .strict()
            .optional(),
        /**
         * A locally generated file (`local-assets/<game>/<file>`) of what each kind of enemy or
         * actor is: `{ actors: { <actorLabelToSlug(label)>: { hp?, stats?, weakTo?, resists?,
         * immuneTo?, absorbs?, drops? } } }` (`ActorNotesFileSchema`), drawn on its pin's card
         * (MAP-20, sdk 0.7.0).
         */
        actorNotes: z
            .object({
                file: z.string().min(1),
                /** also drawn as a Ref section listing every actor the file names (`name`), in
                 * the file's order, each opening its facts (QUEST-09, sdk 0.8.0) */
                reference: z
                    .object({
                        id: Id,
                        title: z.string().min(1),
                        /** a line under the heading */
                        intro: z.string().min(1).optional(),
                        /** the game's own manual names every one, so a name is no spoiler: the
                         * list names them below level 3 though the game keeps no record of
                         * meeting them; what they hold (`where`) still waits (QUEST-14, sdk
                         * 0.22.0) */
                        namesSafe: z.boolean().optional(),
                        /** chips above the list, a row a kind of filter after "All": each
                         * entry's `filters` says which choices it is in (QUEST-20, sdk 0.33.0) */
                        filters: ActorFiltersSchema.optional(),
                    })
                    .strict()
                    .optional(),
            })
            .strict()
            .optional(),
    })
    .strict();
export type Catalogue = z.infer<typeof CatalogueSchema>;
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

function knownIdsOf(cat: Catalogue): KnownIds {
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

function checkConditionReferences(where: string, cond: Condition, known: KnownIds): string[] {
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

function checkDuplicateIds(cat: Catalogue): string[] {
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

function checkStructure(cat: Catalogue, known: KnownIds): string[] {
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

/**
 * The pack contract check: schema-valid, ids unique, and every condition, layout slot and
 * progress counter refers to something the catalogue declares. Returns problems (empty = ok).
 */
export function checkCatalogue(input: unknown): string[] {
    const parsed = CatalogueSchema.safeParse(input);
    if (!parsed.success) {
        return parsed.error.issues.map(i => `schema: ${i.path.join('.')}: ${i.message}`);
    }
    /* the names first (NAMEDCOND-04..06): every other rule reads the resolved catalogue */
    const resolution = resolveNamedConditionsOf(parsed.data);
    if (!resolution.ok) return resolution.problems;
    const cat = resolution.catalogue;
    const known = knownIdsOf(cat);
    return [
        ...checkDuplicateIds(cat),
        ...actorFilterDeclarationProblems(cat.actorNotes?.reference?.filters),
        /* a name's own chain once, where it is written, not at each place that uses it */
        ...[
            ...conditionSites(parsed.data),
            ...actorFilterSites(cat.actorNotes?.reference?.filters),
        ].flatMap(([where, cond]) => checkConditionReferences(where, cond, known)),
        ...checkStructure(cat, known),
        ...checkMissions(cat),
    ];
}
