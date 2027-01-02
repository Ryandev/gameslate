import { z } from 'zod';
import { CELL_ID_PATTERN } from './cell-id.js';
import { UnsupportedVersionSchema } from './unsupported-version.js';
import { PackViewsSchema } from './views.js';
import { boundedId, boundedRecord, boundedText, STATE_LIMITS } from './state/state-limits.js';

export const GameCapabilitySchema = z.enum([
    'location',
    'map_2d',
    'objectives',
    'inventory',
    /* vitals and counters (there's no `stats` bag in the state since contract 4) */
    'stats',
    'chat_chips',
]);
export type GameCapability = z.infer<typeof GameCapabilitySchema>;

/**
 * Where the game is. A state is the player's progress only once its run (from the game's first
 * state the core reads to the game stopping) has reached play (`playReachedAfter`): a state in
 * `'in_stage'`, or any other phase but `'title'` after one. Before that (boot screens, a logo or
 * intro movie, the title and its attract demos, the file select, the load into the first stage),
 * screens show the state live, but the core keeps nothing from it, even when it carries a place,
 * a position or counters (a demo playing a level): it isn't saved as the last session played,
 * enters no place ("entered" events, the areas visited) and gains no item or objective. A
 * `'title'` state is never the player's, and ends play: what follows is before play again until
 * the next `'in_stage'`.
 */
export const GamePhaseSchema = z.enum([
    'title',
    'menu',
    'loading',
    'cutscene',
    'in_stage',
    'paused',
]);
export type GamePhase = z.infer<typeof GamePhaseSchema>;

/**
 * Whether a run has reached play after a state in `phase`, given whether it had before it
 * (`GamePhaseSchema`): `'in_stage'` reaches it, `'title'` ends it, and every other phase keeps
 * what was (a loading screen between stages or the pause menu after play; a boot screen, an
 * intro cutscene or the file select before it). The state is the player's own when this is true.
 */
export function playReachedAfter(before: boolean, phase: GamePhase): boolean {
    if (phase === 'in_stage') return true;
    if (phase === 'title') return false;
    return before;
}

export const ObjectiveStatusSchema = z.enum(['incomplete', 'complete', 'failed']);
export type ObjectiveStatus = z.infer<typeof ObjectiveStatusSchema>;

export const ObjectiveProgressSchema = z.object({
    current: z.number().int().nonnegative(),
    target: z.number().int().positive(),
});
export type ObjectiveProgress = z.infer<typeof ObjectiveProgressSchema>;

export const Position3DSchema = z.object({
    x: z.number().finite(),
    y: z.number().finite(),
    z: z.number().finite(),
    headingDeg: z.number().finite(),
    roomId: z.number().int().optional(),
});
export type Position3D = z.infer<typeof Position3DSchema>;

const EnemyActorShape = z.object({
    id: boundedId(),
    label: boundedId(),
    /**
     * Where it stands: all three or none, and none only for a boss (MAP-230). A boss that floats
     * or stands fixed has no position in the game's own code; it keeps its named bar and has no
     * marker. Anything else needs one.
     */
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    z: z.number().finite().optional(),
    headingDeg: z.number().finite().optional(),
    roomId: z.number().int().optional(),
    /**
     * The map cell (`data-cell`, a layer's `exploredWhen`) it is in (MAP-150, sdk 0.34.0): where
     * the level hides that cell it is not drawn or named until the cell is explored (MAP-151).
     */
    cell: z.string().regex(CELL_ID_PATTERN, 'a cell id').optional(),
    /**
     * Hit points as the game holds them (MAP-115, sdk 0.33.0): what is left and, where the pack
     * knows it, the full amount. Shown as read, never clamped. Without `full` no bar is drawn.
     */
    health: z
        .object({
            left: z.number().int().nonnegative(),
            full: z.number().int().positive().optional(),
        })
        .optional(),
    /**
     * Its own entry in the pack's actor notes, for two kinds that share a name (MAP-457, #626):
     * a key of that file. Absent, or a key the file lacks, the card uses its label's key.
     */
    notes: boundedId().min(1).optional(),
    /** the pack says this one is a boss: while it is live its fight is named on the Map */
    boss: z.literal(true).optional(),
});

export const EnemyActorSchema = EnemyActorShape.superRefine((a, ctx) => {
    const given = [a.x, a.y, a.z].filter(v => v !== undefined).length;
    if (given === 3 || (given === 0 && a.boss === true)) return;
    ctx.addIssue({
        code: 'custom',
        message:
            given === 0
                ? 'an actor needs x, y and z (only a boss may have no position)'
                : 'x, y and z come together or not at all',
    });
});
export type EnemyActor = z.infer<typeof EnemyActorSchema>;

/** An enemy that has a position: what a marker, a floor, a room covered or a distance reads. */
export type PlacedActor = EnemyActor & { x: number; y: number; z: number };

/** Whether a live enemy has its position (MAP-230): a boss may not, and is then never placed. */
export function isPlaced<T extends EnemyActor>(a: T): a is T & PlacedActor {
    return a.x !== undefined && a.y !== undefined && a.z !== undefined;
}

/** An NPC always has a position: only a boss may be sent without one (MAP-230). */
export const NpcActorSchema = EnemyActorShape.extend({
    x: z.number().finite(),
    y: z.number().finite(),
    z: z.number().finite(),
});
export type NpcActor = z.infer<typeof NpcActorSchema>;

/** The highest number a co-op partner may have on the map: the local player is P1, partners P2 to P16. */
export const MAX_PLAYER_NUMBER = 16;

/**
 * Another player in a co-op session (sdk 0.19.0): their number on the map, where they are (the
 * pack's location id) and, while the game streams it, their position. Nothing that says who they
 * are: no name, team or room, which other people typed. An unknown key is dropped by the schema,
 * so a plugin can't pass one through. `position` needs `locationId`, since a position means
 * nothing without the map it is on.
 */
export const PartnerSchema = z
    .object({
        /** P2, P3 …: kept by the plugin while the partner stays, so their colour doesn't change */
        player: z.number().int().min(2).max(MAX_PLAYER_NUMBER),
        /** absent: the game doesn't say where they are (on a menu, say) */
        locationId: boundedId().optional(),
        position: z
            .object({
                x: z.number().finite(),
                y: z.number().finite(),
                z: z.number().finite(),
                headingDeg: z.number().finite().optional(),
            })
            .optional(),
    })
    .refine(p => p.position === undefined || p.locationId !== undefined, {
        message: 'a partner with a position needs a locationId',
        path: ['position'],
    });
export type Partner = z.infer<typeof PartnerSchema>;

/* no `.max`: numbers 2 to 16, each once, already allow at most 15 */
const PartnersSchema = z.array(PartnerSchema).superRefine((list, ctx) => {
    const seen = new Set<number>();
    for (const [i, p] of list.entries()) {
        if (seen.has(p.player))
            ctx.addIssue({
                code: 'custom',
                message: `two partners are P${p.player}`,
                path: [i, 'player'],
            });
        seen.add(p.player);
    }
});

export const ProvenanceSchema = z.object({
    source: z.enum(['ram', 'save', 'socket']),
    asOf: z.number(),
    frame: z.number().int().optional(),
});
export type DataProvenance = z.infer<typeof ProvenanceSchema>;

/* bounded (state-limits.ts): the state goes to every viewer and into the AI prompt */
export const GameStateSchema = z.object({
    /** before play in its run (`playReachedAfter`): shown live, never kept as the player's progress */
    phase: GamePhaseSchema,
    provenance: ProvenanceSchema,
    locationId: boundedId(),
    difficulty: boundedId().optional(),
    /** one of the pack's declared variants (catalogue `variants`) */
    variant: boundedId().min(1).optional(),
    position: Position3DSchema.nullable(),
    enemies: z.array(EnemyActorSchema).max(STATE_LIMITS.listEntries).optional(),
    npcs: z.array(NpcActorSchema).max(STATE_LIMITS.listEntries).optional(),
    /** co-op partners (sdk 0.19.0); absent: the game has none or isn't in a session */
    partners: PartnersSchema.optional(),
    /** v2: named numbers (hearts, keys, capacities) read by `{ counter }` conditions. */
    counters: boundedRecord(z.number()).optional(),
    /** v2: bitsets as byte arrays (e.g. `gs`, `chest:85`) read by `{ bit }` conditions. */
    flagSets: boundedRecord(
        z.array(z.number().int().min(0).max(255)).max(STATE_LIMITS.flagSetBytes),
    ).optional(),
    /** item ids held; absent = the list isn't read now (a menu, say): `has` is unknown, slots "not tracked" */
    inventory: z.array(boundedId()).max(STATE_LIMITS.listEntries).optional(),
    /**
     * item ids the decoder doesn't read while it reads the rest (sdk 0.5.12): `has` on one is
     * unknown, its slot "not tracked", rather than "not held". Never also in `inventory`
     * (`findInventoryContradiction`).
     */
    inventoryUnread: z.array(boundedId()).max(STATE_LIMITS.listEntries).optional(),
    equipped: boundedId().nullable().optional(),
    objectives: boundedRecord(ObjectiveStatusSchema),
    objectiveProgress: boundedRecord(ObjectiveProgressSchema).optional(),
    flags: boundedRecord(z.boolean()),
});
export type GameState = z.infer<typeof GameStateSchema>;

/**
 * An item listed both as held and as not read: the plugin contradicts itself, so the state is
 * refused (the sandbox's poll) rather than either list believed. `undefined` when there's none.
 */
export function findInventoryContradiction(state: GameState): string | undefined {
    if (!state.inventory || !state.inventoryUnread) return undefined;
    const held = new Set(state.inventory);
    const both = state.inventoryUnread.find(id => held.has(id));
    return both === undefined ? undefined : `inventoryUnread: "${both}" is also in inventory`;
}

/*
 * The GameState fields a pack may leave out ("not tracked / not streamed"). A state:patch names the
 * ones that went from present to absent in `removed`, since JSON has no way to send `undefined`.
 * Mirrors the schema's optional fields; types.test.ts fails when they drift.
 */
export const OptionalStateFieldSchema = z.enum([
    'difficulty',
    'variant',
    'enemies',
    'npcs',
    'partners',
    'counters',
    'flagSets',
    'inventory',
    'inventoryUnread',
    'equipped',
    'objectiveProgress',
]);
export type OptionalStateField = z.infer<typeof OptionalStateFieldSchema>;

export const SessionEventSchema = z.object({
    id: z.string(),
    timestamp: z.number(),
    gameId: z.string(),
    kind: z.enum([
        'stage_entered',
        'objective_completed',
        'objective_failed',
        'item_gained',
        'flag_triggered',
    ]),
    key: z.string(),
    detail: z.string().optional(),
});
export type SessionEvent = z.infer<typeof SessionEventSchema>;

// --- Sequenced Wire Protocol (H7, C4) ---

export const SpotlightTargetSchema = z.object({
    objectiveId: boundedId().optional(),
    landmarkId: boundedId().optional(),
    label: boundedText().optional(),
    clear: z.boolean().optional(),
});
export type SpotlightTarget = z.infer<typeof SpotlightTargetSchema>;

export const MapTrailWaypointSchema = z.object({
    landmarkId: boundedId().optional(),
    world: z.tuple([z.number(), z.number(), z.number()]),
    label: boundedText().optional(),
    layerId: boundedId().optional(),
    /* the place the pin is in: pin ids are unique only within their place, so a screen worded by
     * another place's Next tells a route to its own pin from one to the pin of that id here
     * (SPOILERS-75); a sender from before it sends none */
    placeId: boundedId().optional(),
});
export type MapTrailWaypoint = z.infer<typeof MapTrailWaypointSchema>;

export const MapTrailSchema = z.object({
    label: boundedText(),
    objectiveId: boundedId().optional(),
    nudgeOnly: z.boolean().optional(),
    waypoints: z.array(MapTrailWaypointSchema).max(STATE_LIMITS.trailWaypoints),
});
export type MapTrail = z.infer<typeof MapTrailSchema>;

export const CustomMapPinSchema = z.object({
    id: z.string().min(1).max(80),
    locationId: z.string().min(1).max(80),
    layerId: z.string().min(1).max(80),
    u: z.number().finite(),
    v: z.number().finite(),
    world: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
    label: z.string().min(1).max(120),
    note: z.string().max(400).optional(),
    createdAt: z.number(),
    /* when the page last saved it, a stamp later on every save: a page that sets it takes
     * `ui:pinRefused` for a refusal and gets it back, to tell this save from a later one of the same
     * note (NETWORK-31). A page from before it sets none, and is answered with the list. */
    savedAt: z.number().finite().optional(),
});
export type CustomMapPin = z.infer<typeof CustomMapPinSchema>;

export const ClientWsMessageSchema = z.discriminatedUnion('type', [
    /* sent first by an app from before the pairing token was dropped (2026-12-12): a tab left
     * open across the update still sends it, and the daemon ignores it */
    z.object({
        type: z.literal('auth'),
        token: z.string().optional(),
        lastSessionId: z.string().optional(),
        lastSeq: z.number().int().optional(),
    }),
    z.object({
        type: z.literal('resync'),
    }),
    SpotlightTargetSchema.extend({ type: z.literal('spotlight') }),
    z.object({
        type: z.literal('trail'),
        trail: MapTrailSchema.nullable(),
    }),
    z.object({
        type: z.literal('pin:done'),
        gameId: z.string(),
        pinKey: z.string(),
        done: z.boolean(),
    }),
    z.object({
        type: z.literal('pin:resetGame'),
        gameId: z.string(),
    }),
    z.object({
        type: z.literal('pin:custom:upsert'),
        gameId: z.string(),
        pin: CustomMapPinSchema,
    }),
    z.object({
        type: z.literal('pin:custom:delete'),
        gameId: z.string(),
        pinId: z.string(),
    }),
]);
export type ClientWsMessage = z.infer<typeof ClientWsMessageSchema>;

/**
 * The game whose plugin failed a read (REPORTS-25): the page says that Mabel lost track of it, and
 * when it tries again. Only what the core knows: the names from the plugin's manifest as the daemon loaded
 * it, and the id of the problem it recorded (null when the log couldn't take it), never the
 * plugin's own words.
 */
export const ReadingStoppedSchema = z
    .object({
        gameId: z.string(),
        plugin: z.string().min(1),
        game: z.string().min(1),
        problemId: z.number().int().min(1).nullable(),
        /** milliseconds until Mabel tries again, null when it won't until the game is started again;
         * absent from a service that doesn't say (REPORTS-61) */
        retryInMs: z.number().int().nonnegative().nullable().optional(),
    })
    .strict();
export type ReadingStopped = z.infer<typeof ReadingStoppedSchema>;

export const ServerWsMessageSchema = z.discriminatedUnion('type', [
    /** A running game Mabel can't read (e.g. an unverified build), or null once it's gone. */
    z.object({
        type: z.literal('game:unsupported'),
        detail: z.string().nullable(),
        /** a found game's unchecked version, said in plain words (SHELL-32 to 39) */
        version: UnsupportedVersionSchema.nullable().optional(),
    }),
    /** A plugin failed a read of the running game, or null once reading works again or the game
     * stops (REPORTS-25). */
    z.object({ type: z.literal('game:reading'), stopped: ReadingStoppedSchema.nullable() }),
    z.object({
        type: z.literal('hello'),
        protocolVersion: z.literal(1),
        sessionId: z.string(),
        seq: z.number().int(),
        hostname: z.string(),
        activeGameId: z.string().nullable(),
        stateSchemaVersion: z.number().int().nullable(),
        unsupportedBuild: z.string().nullable().optional(),
        unsupportedVersion: UnsupportedVersionSchema.nullable().optional(),
        /** a game whose reads stopped on its plugin's failure (REPORTS-25) */
        readingStopped: ReadingStoppedSchema.nullable().optional(),
        connectedClients: z.number().int().nonnegative().optional(),
        /** the screens that are not on the PC itself (FIRSTRUN-08) */
        screensAway: z.number().int().nonnegative().optional(),
        /** whether other devices may connect now: a page re-reads the network when it changes */
        networkOn: z.boolean().optional(),
        recentEvents: z.array(SessionEventSchema).optional(),
        activeSpotlight: SpotlightTargetSchema.nullable().optional(),
        activeTrail: MapTrailSchema.nullable().optional(),
        completedPins: z.record(z.string(), z.array(z.string())).optional(),
        customPins: z.record(z.string(), z.array(CustomMapPinSchema)).optional(),
        lastSession: z
            .object({
                gameId: z.string(),
                state: GameStateSchema,
            })
            .nullable()
            .optional(),
    }),
    z.object({
        type: z.literal('state:full'),
        sessionId: z.string(),
        seq: z.number().int(),
        timestamp: z.number(),
        gameId: z.string(),
        stateSchemaVersion: z.number().int(),
        capabilities: z.array(GameCapabilitySchema),
        state: GameStateSchema,
        /** whether the state is the player's: its run has reached play (`playReachedAfter`), as
         * the PC counted it from the run's start. The daemon always says; absent from a source
         * with no daemon (the demo page's engine), where the page counts from what it sees. */
        played: z.boolean().optional(),
    }),
    /** An extraction job wrote new local assets for this game: reload them. */
    z.object({ type: z.literal('assets:updated'), gameId: z.string() }),
    /** A guide was saved or removed on the PC: read the list again (the message names none: the
     * list comes from the PC's own page, never over the live socket). */
    z.object({ type: z.literal('guides:changed') }).strict(),
    /** The running (or last) game's computed views, sent whenever they change. */
    z.object({
        type: z.literal('pack:views'),
        gameId: z.string(),
        views: PackViewsSchema,
    }),
    z.object({
        type: z.literal('state:patch'),
        sessionId: z.string(),
        seq: z.number().int(),
        baseSeq: z.number().int(),
        timestamp: z.number(),
        gameId: z.string(),
        patch: GameStateSchema.partial(),
        /** fields the pack stopped reporting: the client deletes them (absent = none removed) */
        removed: z.array(OptionalStateFieldSchema).optional(),
    }),
    z.object({
        type: z.literal('event'),
        sessionId: z.string(),
        seq: z.number().int(),
        event: SessionEventSchema,
    }),
    z.object({
        type: z.literal('ui:spotlight'),
        timestamp: z.number(),
        target: SpotlightTargetSchema.nullable(),
    }),
    z.object({
        type: z.literal('ui:trail'),
        timestamp: z.number(),
        trail: MapTrailSchema.nullable(),
    }),
    z.object({
        type: z.literal('ui:completedPins'),
        timestamp: z.number(),
        completedPins: z.record(z.string(), z.array(z.string())),
    }),
    z.object({
        type: z.literal('ui:customPins'),
        timestamp: z.number(),
        customPins: z.record(z.string(), z.array(CustomMapPinSchema)),
    }),
    /* a new note the daemon did not keep: only its screen is told, and only which one (NETWORK-31) */
    z.object({
        type: z.literal('ui:pinRefused'),
        timestamp: z.number(),
        gameId: z.string(),
        pinId: z.string().max(80),
        savedAt: z.number().finite(),
    }),
    z.object({
        type: z.literal('game:stopped'),
        sessionId: z.string(),
        seq: z.number().int(),
        timestamp: z.number(),
        gameId: z.string(),
    }),
    z.object({
        type: z.literal('heartbeat'),
        sessionId: z.string(),
        seq: z.number().int(),
        timestamp: z.number(),
        connectedClients: z.number().int().nonnegative().optional(),
        /** the screens that are not on the PC itself (FIRSTRUN-08) */
        screensAway: z.number().int().nonnegative().optional(),
        /** whether other devices may connect now: a page re-reads the network when it changes */
        networkOn: z.boolean().optional(),
    }),
    z.object({
        type: z.literal('daemon:shutdown'),
        timestamp: z.number(),
    }),
]);
export type ServerWsMessage = z.infer<typeof ServerWsMessageSchema>;
