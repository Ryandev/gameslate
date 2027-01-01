import { isPlaced } from '../types.js';
import type { GameState, OptionalStateField } from '../types-schema.js';

/*
 * What changed between two samples of the same game in the same location, as the patch sent to
 * connected screens. A new location (or game) sends state:full instead, so locationId never patches.
 */

/** Below these, movement is sensor noise and not worth a frame. */
const POSITION_EPSILON = 0.25;
const HEADING_EPSILON_DEG = 2;
const ACTOR_EPSILON = 0.6;

/*
 * Fields compared below rather than by value. Everything else in GameState is compared by value and
 * is discrete, so a field added to the schema is patched without touching this file.
 */
export const COMPARED_SEPARATELY = new Set<keyof GameState>([
    /* a new location sends state:full */
    'locationId',
    /* `asOf` changes every sample; it describes the sample, not the game */
    'provenance',
    'position',
    'enemies',
    'npcs',
    'partners',
    /* changes continuously (MM clock), so it is a live frame, not a discrete one */
    'counters',
]);

export interface StateDiff {
    patch: Partial<GameState>;
    /**
     * Fields present before and absent now. JSON drops an `undefined` in the patch, and a client
     * merging the patch would keep the old value, so a removal is sent by name instead.
     */
    removed: OptionalStateField[];
    /** Items, objectives, flags…: always delivered, and the last session is saved at once. */
    discrete: boolean;
    /** Movement and counters: may drop under backpressure (the next sample supersedes it). */
    live: boolean;
}

export const sameValue = (a: unknown, b: unknown): boolean =>
    JSON.stringify(a) === JSON.stringify(b);

export function setField<K extends keyof GameState>(
    patch: Partial<GameState>,
    k: K,
    v: GameState[K],
) {
    patch[k] = v;
}

export function positionMoved(a: GameState['position'], b: GameState['position']): boolean {
    if (a === null || b === null) return a !== b;
    const raw = Math.abs(b.headingDeg - a.headingDeg) % 360;
    const turned = raw > 180 ? 360 - raw : raw;
    return (
        Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) >= POSITION_EPSILON ||
        turned >= HEADING_EPSILON_DEG ||
        a.roomId !== b.roomId
    );
}

type Actors = GameState['enemies'];
type ActorChange = 'none' | 'moved' | 'changed';

type Actor = NonNullable<Actors>[number];

const healthChanged = (a: Actor, b: Actor): boolean =>
    a.health?.left !== b.health?.left || a.health?.full !== b.health?.full;

/** What, not where: who it is, which room and cell the Map shows it in (MAP-150), its name and boss mark. */
const actorIdentityChanged = (x: Actor, y: Actor): boolean =>
    x.id !== y.id ||
    x.roomId !== y.roomId ||
    x.boss !== y.boss ||
    x.cell !== y.cell ||
    x.label !== y.label;

/** The facing an enemy is drawn with; gaining or losing it counts as a turn. */
function headingTurned(a: number | undefined, b: number | undefined): boolean {
    if (a === undefined || b === undefined) return a !== b;
    const raw = Math.abs(b - a) % 360;
    return (raw > 180 ? 360 - raw : raw) >= HEADING_EPSILON_DEG;
}

/** 'changed' when actors appear, leave or swap rooms or cells; 'moved' when they only walk about. */
export function actorChange(a: Actors, b: Actors): ActorChange {
    if (a === undefined || b === undefined) return a === b ? 'none' : 'changed';
    if (a.length !== b.length) return 'changed';
    let moved = false;
    for (const [i, x] of a.entries()) {
        const y = b[i];
        if (!y || actorIdentityChanged(x, y)) return 'changed';
        if (headingTurned(x.headingDeg, y.headingDeg)) moved = true;
        /* a boss with no position (MAP-230) has none to move: gaining or losing it is a change */
        if (isPlaced(x) !== isPlaced(y)) return 'changed';
        if (
            isPlaced(x) &&
            isPlaced(y) &&
            Math.hypot(y.x - x.x, y.y - x.y, y.z - x.z) >= ACTOR_EPSILON
        ) {
            moved = true;
        }
        /* a hit that moves nobody still changes the bar (MAP-115) */
        if (healthChanged(x, y)) moved = true;
    }
    return moved ? 'moved' : 'none';
}

type Partners = GameState['partners'];
type PartnerPosition = NonNullable<NonNullable<Partners>[number]['position']>;

function partnerMoved(a: PartnerPosition, b: PartnerPosition): boolean {
    const raw = Math.abs((b.headingDeg ?? 0) - (a.headingDeg ?? 0)) % 360;
    const turned = raw > 180 ? 360 - raw : raw;
    return (
        Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) >= ACTOR_EPSILON ||
        turned >= HEADING_EPSILON_DEG ||
        (a.headingDeg === undefined) !== (b.headingDeg === undefined)
    );
}

/** 'changed' when a partner joins, leaves or changes place; 'moved' when they only walk about. */
export function partnerChange(a: Partners, b: Partners): ActorChange {
    if (a === undefined || b === undefined) return a === b ? 'none' : 'changed';
    if (a.length !== b.length) return 'changed';
    let moved = false;
    for (const [i, x] of a.entries()) {
        const y = b[i];
        if (!y || x.player !== y.player || x.locationId !== y.locationId) return 'changed';
        if (!x.position || !y.position) {
            if (x.position !== y.position) return 'changed';
        } else if (partnerMoved(x.position, y.position)) moved = true;
    }
    return moved ? 'moved' : 'none';
}
