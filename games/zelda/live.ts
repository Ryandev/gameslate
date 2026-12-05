/*
 * Live-memory helpers shared by the two Zelda ports (Ship of Harkinian and 2 Ship 2 Harkinian):
 * both run the decomp's Actor/PlayState structs, so reading actors and turning save fields into
 * GameState values works the same way; only the offsets differ (games/<id>/offsets.ts).
 */
import type { GameMemory } from '@gameslate/sdk/plugin';
import type {
    Bytes,
    CatalogueCounter,
    EnemyActor,
    GamePhase,
    NpcActor,
    Position3D,
} from '@gameslate/sdk';

/** An actor label, or a function choosing one from the actor's params (null = don't show). */
export type ActorLabel = string | ((params: number) => string | null);

export function labelActor(
    table: ReadonlyMap<number, ActorLabel>,
    actorId: number,
    params: number,
): string | null {
    const label = table.get(actorId);
    return typeof label === 'function' ? label(params) : (label ?? null);
}

/* En_Firefly (Keese) params & 7 picks the element in both games. */
const KEESE_FIRE = 1;
const KEESE_ICE = 4;
export function keeseLabel(params: number): string {
    const element = params & 0x7;
    if (element === KEESE_FIRE) return 'Fire Keese';
    if (element === KEESE_ICE) return 'Ice Keese';
    return 'Keese';
}

/** How a build stores numbers: the PC ports are 64-bit little-endian, the N64 32-bit big-endian. */
export interface Platform {
    bigEndian: boolean;
    pointerBytes: 4 | 8;
}
export const PC_X64: Platform = { bigEndian: false, pointerBytes: 8 };
export const N64: Platform = { bigEndian: true, pointerBytes: 4 };

/** Reads of one build's numbers from a block of its memory. */
export const fieldsOf = (buf: Bytes, p: Platform) => ({
    u16: (at: number) => (p.bigEndian ? buf.readUInt16BE(at) : buf.readUInt16LE(at)),
    s16: (at: number) => (p.bigEndian ? buf.readInt16BE(at) : buf.readInt16LE(at)),
    u32: (at: number) => (p.bigEndian ? buf.readUInt32BE(at) : buf.readUInt32LE(at)),
    s32: (at: number) => (p.bigEndian ? buf.readInt32BE(at) : buf.readInt32LE(at)),
    f32: (at: number) => (p.bigEndian ? buf.readFloatBE(at) : buf.readFloatLE(at)),
    ptr: (at: number): bigint => {
        if (p.pointerBytes === 4)
            return BigInt(p.bigEndian ? buf.readUInt32BE(at) : buf.readUInt32LE(at));
        return p.bigEndian ? buf.readBigUInt64BE(at) : buf.readBigUInt64LE(at);
    },
});

/** Where the Actor struct fields live in one build. */
export interface ActorLayout {
    platform: Platform;
    id: number;
    room: number;
    params: number;
    worldPos: number;
    shapeRotY: number;
    next: number;
    update: number;
    /** Bytes to read per actor: enough to cover `update`. */
    bytes: number;
}

/* Pointers below this are null-ish, never a heap actor. */
export const MIN_HEAP_POINTER = 0x10000n;
/* Bytes of the player actor read for position, rotation and room. */
const PLAYER_ACTOR_BYTES = 0xe0;
/* World coordinates are s16-range; anything beyond is a garbage read. */
const MAX_ABS_COORD = 32760;
const U16_TURN = 65536;
const MAX_ACTORS = 32;
const ENEMY_LIST_STEPS = 32;
const NPC_LIST_STEPS = 48;
/* Two NPCs with the same label closer than this are one NPC seen twice (e.g. a prop + its NPC). */
const NPC_DUPLICATE_RADIUS = 18;

export function readPtrAt(reader: GameMemory, at: bigint, p: Platform): bigint {
    const buf = reader.read(at, p.pointerBytes);
    return buf ? fieldsOf(buf, p).ptr(0) : 0n;
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

export const isPlausibleCoord = (x: number, y: number, z: number): boolean =>
    [x, y, z].every(v => Number.isFinite(v) && Math.abs(v) < MAX_ABS_COORD);

export interface PlayerActorFields {
    pos: { x: number; y: number; z: number };
    yawU16: number;
    room: number;
}

export function readPlayerActor(
    reader: GameMemory,
    playerPtr: bigint,
    layout: ActorLayout,
): PlayerActorFields | null {
    if (playerPtr <= MIN_HEAP_POINTER || !reader.isValidRange(playerPtr, PLAYER_ACTOR_BYTES)) {
        return null;
    }
    const a = reader.read(playerPtr, PLAYER_ACTOR_BYTES);
    if (!a) return null;
    const f = fieldsOf(a, layout.platform);
    return {
        pos: {
            x: f.f32(layout.worldPos + 0),
            y: f.f32(layout.worldPos + 4),
            z: f.f32(layout.worldPos + 8),
        },
        yawU16: f.u16(layout.shapeRotY),
        room: a.readInt8(layout.room),
    };
}

/** One actor parsed from its struct, or null when it has no label or a garbage position. */
function actorFromBytes(
    buf: Bytes,
    layout: ActorLayout,
    label: string,
    id: string,
): EnemyActor | null {
    const f = fieldsOf(buf, layout.platform);
    const x = f.f32(layout.worldPos + 0);
    const y = f.f32(layout.worldPos + 4);
    const z = f.f32(layout.worldPos + 8);
    if (!isPlausibleCoord(x, y, z)) return null;
    const room = buf.readInt8(layout.room);
    const rot = f.u16(layout.shapeRotY);
    return {
        id,
        label,
        x: round1(x),
        y: round1(y),
        z: round1(z),
        headingDeg: Math.round(((rot & 0xffff) / U16_TURN) * 3600) / 10,
        ...(room >= 0 ? { roomId: room } : {}),
    };
}

/** An actor's label and raw (unrounded) x/z, for the NPC duplicate check. */
interface RawActor {
    label: string;
    x: number;
    z: number;
}

interface ActorWalk {
    layout: ActorLayout;
    /** Label for a live actor (its update function is set), or null to skip it. */
    label: (actorId: number, params: number) => string | null;
    idPrefix: string;
    maxSteps: number;
    /** True when an actor already kept makes this one a duplicate. */
    isDuplicate: (actor: RawActor, kept: readonly EnemyActor[]) => boolean;
}

/** The actor at `at` if it is live, labelled and sanely placed, plus the pointer to the next one. */
function readListedActor(
    reader: GameMemory,
    at: bigint,
    walk: ActorWalk,
    kept: readonly EnemyActor[],
): { actor: EnemyActor | null; next: bigint } | null {
    const { layout } = walk;
    const buf = reader.read(at, layout.bytes);
    if (!buf) return null;
    const f = fieldsOf(buf, layout.platform);
    const next = f.ptr(layout.next);
    const live = f.ptr(layout.update) !== 0n;
    const label = live ? walk.label(f.u16(layout.id), f.u16(layout.params)) : null;
    if (!label) return { actor: null, next };
    const actor = actorFromBytes(buf, layout, label, `${walk.idPrefix}${at.toString(16)}`);
    const raw = { label, x: f.f32(layout.worldPos + 0), z: f.f32(layout.worldPos + 8) };
    return { actor: actor && !walk.isDuplicate(raw, kept) ? actor : null, next };
}

/* Follows each list's `next` chain from PlayState's actor list heads, sharing one visited set. */
function walkActorLists(
    reader: GameMemory,
    heads: readonly bigint[],
    walk: ActorWalk,
): EnemyActor[] {
    const out: EnemyActor[] = [];
    const seen = new Set<bigint>();
    for (const head of heads) {
        let cur = readPtrAt(reader, head, walk.layout.platform);
        for (let step = 0; step < walk.maxSteps; step++) {
            if (cur <= MIN_HEAP_POINTER || out.length >= MAX_ACTORS) break;
            if (seen.has(cur) || !reader.isValidRange(cur, walk.layout.bytes)) break;
            seen.add(cur);
            const listed = readListedActor(reader, cur, walk, out);
            if (!listed) break;
            if (listed.actor) out.push(listed.actor);
            cur = listed.next;
        }
    }
    return out;
}

export function readEnemies(
    reader: GameMemory,
    heads: readonly bigint[],
    layout: ActorLayout,
    label: (actorId: number, params: number) => string | null,
): EnemyActor[] {
    return walkActorLists(reader, heads, {
        layout,
        label,
        idPrefix: 'live_',
        maxSteps: ENEMY_LIST_STEPS,
        isDuplicate: () => false,
    });
}

/* exact in every JS engine (Math.hypot and ** aren't), so the sandbox decides as natively */
const distanceXz = (dx: number, dz: number): number => Math.sqrt(dx * dx + dz * dz);

/* Compares the new actor's raw x/z with kept NPCs' rounded positions, as the original reader did. */
const isNearSameLabel = (actor: RawActor, kept: readonly NpcActor[]): boolean =>
    kept.some(
        p =>
            p.label === actor.label &&
            distanceXz(actor.x - p.x, actor.z - p.z) < NPC_DUPLICATE_RADIUS,
    );

export function readNpcs(
    reader: GameMemory,
    heads: readonly bigint[],
    layout: ActorLayout,
    label: (actorId: number) => string | null,
): NpcActor[] {
    return walkActorLists(reader, heads, {
        layout,
        label: actorId => label(actorId),
        idPrefix: 'npc_',
        maxSteps: NPC_LIST_STEPS,
        isDuplicate: isNearSameLabel,
    });
}

const POSITIONED_PHASES = new Set<GamePhase>(['in_stage', 'paused', 'cutscene']);

/** The player's GameState position from Link's actor, when the phase has one. */
export function zeldaPosition(
    pos: { x: number; y: number; z: number } | null,
    yawU16: number,
    roomId: number | undefined,
    phase: GamePhase,
): Position3D | null {
    if (!pos || !POSITIONED_PHASES.has(phase) || !isPlausibleCoord(pos.x, pos.y, pos.z)) {
        return null;
    }
    const yawDeg = ((yawU16 & 0xffff) / U16_TURN) * 360;
    return {
        x: round1(pos.x),
        y: round1(pos.y),
        z: round1(pos.z),
        headingDeg: round1(yawDeg),
        roomId: roomId !== undefined && roomId >= 0 ? roomId : undefined,
    };
}

const clampUnit = (v: number): number => Math.max(0, Math.min(1, Math.round(v * 100) / 100));

/* Magic capacity before the save records one (one magic bar). */
const DEFAULT_MAGIC_CAPACITY = 0x30;

export function healthFraction(health: number, healthCapacity: number): number {
    return healthCapacity > 0 ? clampUnit(health / healthCapacity) : 1;
}

export function magicFraction(magicLevel: number, magic: number, magicCapacity: number): number {
    const capacity = magicCapacity > 0 ? magicCapacity : DEFAULT_MAGIC_CAPACITY;
    return magicLevel > 0 ? clampUnit(magic / capacity) : 0;
}

/** The meters every Zelda save has */
export interface ZeldaMeters {
    health: number;
    healthCapacity: number;
    magicLevel: number;
    magic: number;
    magicCapacity: number;
}

/*
 * Health and magic as whole percents, for the `healthPct` / `magicPct` counters (role health /
 * magic). Magic is left out until the player has a magic meter: none at all is not "0% magic".
 */
export function meterCounters(m: ZeldaMeters): Record<string, number> {
    return {
        healthPct: Math.round(healthFraction(m.health, m.healthCapacity) * 100),
        ...(m.magicLevel > 0
            ? { magicPct: Math.round(magicFraction(m.magicLevel, m.magic, m.magicCapacity) * 100) }
            : {}),
    };
}

/** The catalogue counters `meterCounters` fills */
export const METER_COUNTERS = [
    { id: 'healthPct', label: 'Health', role: 'health', max: 100, format: 'percent' },
    { id: 'magicPct', label: 'Magic', role: 'magic', max: 100, format: 'percent' },
] as const satisfies CatalogueCounter[];
