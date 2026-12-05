import type { GamePlugin, GameMemory, PluginSession } from '@gameslate/sdk/plugin';
import { seqlockSample } from '@gameslate/sdk/plugin';
import type { EnemyActor, ObjectiveProgress } from '@gameslate/sdk';
import type { TimeSplitters2RawSnapshot } from './decode.js';
import { decodeTimeSplitters2Snapshot, MAX_PROGRESS_TARGET, MODE_STORY } from './decode.js';
import { isStoryFriendlyCharacter, MENU_LEVEL_IDS, TS2_CHAR_NAMES } from './ids.js';
import type { Ts2ProgressSpec } from './offsets.js';
import { TS2_OBJECTIVE_PROGRESS_SPECS, TS2_OFFSETS as O, TS2_SUPPORTED_BUILDS } from './offsets.js';

type Snapshot = Omit<TimeSplitters2RawSnapshot, 'timestamp' | 'frame'>;
type PlayerFields = Pick<
    Snapshot,
    | 'hasLocalPlayer'
    | 'playerState'
    | 'pos'
    | 'yawDeg'
    | 'roomId'
    | 'health'
    | 'maxHealth'
    | 'armor'
    | 'maxArmor'
    | 'rightWeaponId'
    | 'leftWeaponId'
    | 'carriedItemIds'
>;

/* Pointers below this are null-ish, never a heap object. */
const MIN_HEAP_POINTER = 0x10000n;
/* Bytes read per struct: enough to cover every offset used from it. */
const PLAYER_BYTES = 0x2c0;
const ENTITY_BYTES = 0x218;
const CHARACTER_ENTITY_BYTES = 0x210;
const CHR_HEADER_BYTES = 0x120;
const MAX_LOCAL_PLAYERS = 8;
/* entity.roomId is a 1-based portal section index; beyond this it's a bad read. */
const MAX_ROOM = 512;
const MAX_OBJECTIVES = 24;
const MAX_HEALTH_ZERO_ENTITIES = 32;
const ENTITY_TYPE_CHARACTER = 8;
const MAX_WEAPON_ID = 40;
const MAX_ENEMIES = 48;
const MAX_NPCS = 24;
const MAX_ABS_COORD = 100000;

/* What the player has before the local player struct is read. */
const NO_PLAYER: PlayerFields = {
    hasLocalPlayer: false,
    playerState: 0,
    pos: null,
    yawDeg: 0,
    roomId: undefined,
    health: 100,
    maxHealth: 100,
    armor: 0,
    maxArmor: 100,
    rightWeaponId: 0,
    leftWeaponId: 0,
    carriedItemIds: [],
};

const validRoom = (room: number): number | undefined =>
    room >= 1 && room < MAX_ROOM ? room : undefined;
const round2 = (v: number): number => Math.round(v * 100) / 100;

/** Typed reads relative to the game module (RVAs) or at absolute addresses. */
class Ts2Memory {
    constructor(
        readonly reader: GameMemory,
        private readonly base: bigint,
    ) {}

    rva(rva: number): bigint {
        return this.base + BigInt(rva);
    }

    i32(addr: bigint): number | null {
        return this.reader.read(addr, 4)?.readInt32LE(0) ?? null;
    }

    u32(addr: bigint): number | null {
        return this.reader.read(addr, 4)?.readUInt32LE(0) ?? null;
    }

    /** A pointer, 0n when it is null-ish, or null when the read failed. */
    ptr(addr: bigint): bigint | null {
        const p = this.reader.read(addr, 8)?.readBigUInt64LE(0);
        if (p === undefined) return null;
        return p >= MIN_HEAP_POINTER ? p : 0n;
    }
}

/** Armour, guns and owned weapons from the character (chr) struct. */
type ChrFields = Pick<
    PlayerFields,
    'armor' | 'maxArmor' | 'rightWeaponId' | 'leftWeaponId' | 'carriedItemIds'
>;

function readChr(mem: Ts2Memory, chrPtr: bigint): ChrFields {
    const carriedItemIds: number[] = [];
    const out: ChrFields = {
        armor: 0,
        maxArmor: 100,
        rightWeaponId: 0,
        leftWeaponId: 0,
        carriedItemIds,
    };
    const hdr = mem.reader.read(chrPtr, CHR_HEADER_BYTES);
    if (hdr) {
        const armor = hdr.readFloatLE(O.chr.armor);
        const maxArmor = hdr.readFloatLE(O.chr.maxArmor);
        if (Number.isFinite(armor) && Number.isFinite(maxArmor) && maxArmor > 0) {
            out.armor = armor;
            out.maxArmor = maxArmor;
        }
        out.rightWeaponId = hdr.readInt32LE(O.chr.rightGunWeaponId);
    }
    out.leftWeaponId = mem.i32(chrPtr + BigInt(O.chr.leftGunWeaponId)) ?? 0;
    /* The HUD weapon carousel: int32[40], non-zero at [i] => owns weapon i + 1. */
    const owned = mem.reader.read(
        chrPtr + BigInt(O.chr.ownedWeaponsOffset),
        O.chr.ownedWeaponsCount * 4,
    );
    for (let w = 0; owned && w < O.chr.ownedWeaponsCount; w++) {
        if (owned.readInt32LE(w * 4) !== 0) carriedItemIds.push(w + 1);
    }
    if (out.rightWeaponId <= 0) {
        const eq = mem.i32(chrPtr + BigInt(O.chr.equippedWeaponId));
        if (eq !== null && eq >= 1 && eq <= MAX_WEAPON_ID) out.rightWeaponId = eq;
    }
    return out;
}

/** Item ids in the 30-slot pickup pool whose owner is the player's entity. */
function readPickupsOwnedBy(mem: Ts2Memory, owner: bigint): number[] {
    const pool = mem.ptr(mem.rva(O.rva.pickupPoolPtr));
    if (!pool) return [];
    const { slotsOffset, slotCount, slotStride, itemId, ownerEntityPtr } = O.pickupPool;
    const slots = mem.reader.read(pool + BigInt(slotsOffset), slotCount * slotStride);
    if (!slots) return [];
    const ids: number[] = [];
    for (let s = 0; s < slotCount; s++) {
        const id = slots.readInt32LE(s * slotStride + itemId);
        if (id > 0 && slots.readBigUInt64LE(s * slotStride + ownerEntityPtr) === owner)
            ids.push(id);
    }
    return ids;
}

/** Room, health and (via chr and the pickup pool) equipment from the player's entity. */
function readEntity(mem: Ts2Memory, entityPtr: bigint, base: PlayerFields): PlayerFields {
    const ent = mem.reader.read(entityPtr, ENTITY_BYTES);
    if (!ent) return base;
    const hp = ent.readFloatLE(O.entity.health);
    const maxHp = ent.readFloatLE(O.entity.maxHealth);
    const validHp = Number.isFinite(hp) && Number.isFinite(maxHp) && maxHp > 0;
    const chrPtr = ent.readBigUInt64LE(O.entity.chrPtr);
    const chr = chrPtr >= MIN_HEAP_POINTER ? readChr(mem, chrPtr) : null;
    return {
        ...base,
        roomId: validRoom(ent.readInt32LE(O.entity.roomId)) ?? base.roomId,
        ...(validHp ? { health: hp, maxHealth: maxHp } : {}),
        ...(chr ?? {}),
        carriedItemIds: [...(chr?.carriedItemIds ?? []), ...readPickupsOwnedBy(mem, entityPtr)],
    };
}

function readLocalPlayer(mem: Ts2Memory): { player: PlayerFields; entityPtr: bigint } {
    const none = { player: NO_PLAYER, entityPtr: 0n };
    const playerPtr = mem.ptr(mem.rva(O.rva.localPlayerPtr));
    if (!playerPtr) return none;
    const p = mem.reader.read(playerPtr, PLAYER_BYTES);
    if (!p) return none;
    const index = p.readInt32LE(O.player.index);
    if (index < 0 || index >= MAX_LOCAL_PLAYERS) return none;
    const player: PlayerFields = {
        ...NO_PLAYER,
        hasLocalPlayer: true,
        pos: {
            x: p.readFloatLE(O.player.posX),
            y: p.readFloatLE(O.player.posY),
            z: p.readFloatLE(O.player.posZ),
        },
        yawDeg: p.readFloatLE(O.player.yawDeg),
        playerState: p.readInt32LE(O.player.state),
        roomId: validRoom(p.readInt32LE(O.player.roomId)),
    };
    const entityPtr = p.readBigUInt64LE(O.player.entityPtr);
    if (entityPtr < MIN_HEAP_POINTER) return { player, entityPtr: 0n };
    return { player: readEntity(mem, entityPtr, player), entityPtr };
}

function readObjectiveStatuses(mem: Ts2Memory): number[] {
    const arr = mem.ptr(mem.rva(O.rva.objectivesArrayPtr));
    const count = mem.i32(mem.rva(O.rva.totalObjectivesCount)) ?? 0;
    if (!arr || count <= 0 || count > MAX_OBJECTIVES) return [];
    const buf = mem.reader.read(arr, count * O.objective.stride);
    if (!buf) return [];
    return Array.from({ length: count }, (_, i) =>
        buf.readInt32LE(i * O.objective.stride + O.objective.status),
    );
}

/* Counts entities in a pointer array whose health has dropped to zero (destroyed targets). */
function countDestroyed(
    mem: Ts2Memory,
    spec: Extract<Ts2ProgressSpec, { kind: 'entityHealthZero' }>,
) {
    const count = mem.i32(mem.rva(spec.countRva));
    if (count === null || count <= 0 || count > MAX_HEALTH_ZERO_ENTITIES) return null;
    const ptrs = mem.reader.read(mem.rva(spec.ptrArrayRva), count * 8);
    if (!ptrs) return null;
    let destroyed = 0;
    for (let i = 0; i < count; i++) {
        const ent = ptrs.readBigUInt64LE(i * 8);
        const hp =
            ent >= MIN_HEAP_POINTER ? mem.reader.read(ent + BigInt(O.entity.health), 4) : null;
        if (hp && hp.readFloatLE(0) <= 0) destroyed++;
    }
    return { current: destroyed, target: count };
}

function readProgressValues(
    mem: Ts2Memory,
    spec: Ts2ProgressSpec,
): { current: number | null; target: number | null } | null {
    switch (spec.kind) {
        case 'direct': {
            const target =
                spec.fixedTarget ??
                (spec.tgtRva !== undefined ? mem.i32(mem.rva(spec.tgtRva)) : null);
            return { current: mem.i32(mem.rva(spec.curRva)), target };
        }
        case 'totalMinusRem': {
            const total = mem.i32(mem.rva(spec.totalRva));
            const rem = mem.i32(mem.rva(spec.remRva));
            return total !== null && rem !== null ? { current: total - rem, target: total } : null;
        }
        case 'twoFlags': {
            const a = mem.i32(mem.rva(spec.flagARva));
            const b = mem.i32(mem.rva(spec.flagBRva));
            return a !== null && b !== null
                ? { current: (a !== 0 ? 1 : 0) + (b !== 0 ? 1 : 0), target: 2 }
                : null;
        }
        case 'entityHealthZero':
            return countDestroyed(mem, spec);
    }
}

function readObjectiveProgress(
    mem: Ts2Memory,
    levelId: number,
    gameMode: number,
): Record<string, ObjectiveProgress> | undefined {
    const specs = TS2_OBJECTIVE_PROGRESS_SPECS[levelId];
    if (!specs || gameMode !== MODE_STORY) return undefined;
    let out: Record<string, ObjectiveProgress> | undefined;
    for (const spec of specs) {
        const v = readProgressValues(mem, spec);
        const target = v?.target ?? null;
        const current = v?.current ?? null;
        if (current === null || target === null || target <= 0 || target > MAX_PROGRESS_TARGET)
            continue;
        out ??= {};
        out[spec.objId] = { current: Math.max(0, Math.min(target, current)), target };
    }
    return out;
}

/** A live, sanely placed character in pool slot `i`, with its character id. */
function readCharacterSlot(
    mem: Ts2Memory,
    pool: bigint,
    i: number,
    localEntity: bigint,
): { actor: EnemyActor; charId: number } | null {
    const slot = pool + BigInt(i * O.chr.stride);
    const entPtr = mem.ptr(slot + BigInt(O.chr.entityPtr));
    if (!entPtr || entPtr === localEntity) return null;
    const ent = mem.reader.read(entPtr, CHARACTER_ENTITY_BYTES);
    if (!ent || ent.readInt32LE(O.entity.type) !== ENTITY_TYPE_CHARACTER) return null;
    const hp = ent.readFloatLE(O.entity.health);
    if (!Number.isFinite(hp) || hp <= 0) return null;
    const x = ent.readFloatLE(O.entity.posX);
    const y = ent.readFloatLE(O.entity.posY);
    const z = ent.readFloatLE(O.entity.posZ);
    if (![x, y, z].every(v => Number.isFinite(v) && Math.abs(v) < MAX_ABS_COORD)) return null;
    const charId = mem.reader.read(slot + BigInt(O.chr.charId), 2)?.readInt16LE(0) ?? -1;
    const room = validRoom(ent.readInt32LE(O.entity.roomId));
    return {
        charId,
        actor: {
            id: `ts2_chr_${i}`,
            label: TS2_CHAR_NAMES[charId] ?? 'Enemy',
            x: round2(x),
            y: round2(y),
            z: round2(z),
            ...(room !== undefined ? { roomId: room } : {}),
        },
    };
}

/* Live characters from TS2's character pool: enemies, plus Story Mode's hostages and civilians. */
function readCharacters(
    mem: Ts2Memory,
    gameMode: number,
    localEntity: bigint,
): Pick<Snapshot, 'enemies' | 'npcs'> {
    const enemies: EnemyActor[] = [];
    const npcs: EnemyActor[] = [];
    const pool = mem.ptr(mem.rva(O.rva.chrPoolPtr));
    for (let i = 0; pool && i < O.chr.slotCount && enemies.length < MAX_ENEMIES; i++) {
        const found = readCharacterSlot(mem, pool, i, localEntity);
        if (!found) continue;
        if (gameMode === MODE_STORY && isStoryFriendlyCharacter(found.charId)) {
            if (npcs.length < MAX_NPCS) npcs.push(found.actor);
        } else {
            enemies.push(found.actor);
        }
    }
    return { enemies, npcs };
}

function readSnapshot(mem: Ts2Memory): Snapshot | null {
    const levelId = mem.i32(mem.rva(O.rva.currentLevelId));
    const gameMode = mem.i32(mem.rva(O.rva.gameMode));
    const difficulty = mem.i32(mem.rva(O.rva.storyDifficulty));
    const pauseState = mem.i32(mem.rva(O.rva.pauseState));
    if (levelId === null || gameMode === null || difficulty === null || pauseState === null)
        return null;
    const { player, entityPtr } = readLocalPlayer(mem);
    const inLevel =
        player.hasLocalPlayer && gameMode !== 0 && !MENU_LEVEL_IDS.has(levelId) && levelId > 0;
    return {
        levelId,
        gameMode,
        difficulty,
        pauseState,
        ...player,
        objectiveStatuses: readObjectiveStatuses(mem),
        objectiveProgress: readObjectiveProgress(mem, levelId, gameMode),
        ...(inLevel ? readCharacters(mem, gameMode, entityPtr) : { enemies: [], npcs: [] }),
    };
}

function createTs2Session(mem: Ts2Memory): PluginSession {
    let lastTick = -1;
    /* While paused (or the tick stalls) the game tick can't detect torn reads: count polls. */
    let fallbackCounter = 0;
    return {
        poll() {
            mem.reader.refreshMappings();
            const rawTick = mem.u32(mem.rva(O.rva.gameTick));
            if (rawTick === null) return null;
            const pauseNow = mem.i32(mem.rva(O.rva.pauseState)) ?? 0;
            const useLiveSeqlock = pauseNow === 0 && rawTick !== lastTick;
            lastTick = rawTick;
            fallbackCounter = (fallbackCounter + 1) & 0x7fffffff;
            const readFrame = (): number | null =>
                useLiveSeqlock ? mem.u32(mem.rva(O.rva.gameTick)) : fallbackCounter;
            const sampled = seqlockSample(readFrame, () => readSnapshot(mem));
            if (!sampled) return null;
            return decodeTimeSplitters2Snapshot({
                timestamp: Date.now(),
                frame: rawTick,
                ...sampled.value,
            });
        },
        /* nothing of its own to release: the core closes the game's memory */
        close: () => undefined,
    };
}

export const timeSplitters2Plugin: GamePlugin = {
    gameId: 'timesplitters-2',
    stateSchemaVersion: 1,
    capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
    supportedBuildIds: TS2_SUPPORTED_BUILDS,
    executableHints: ['TimeSplitters2.exe'],

    createSession(reader) {
        /* PE images have no ELF symbols: refuse anything but the build the RVAs were taken from. */
        if (!reader.buildId || !TS2_SUPPORTED_BUILDS.has(reader.buildId)) return null;
        if (reader.moduleBase < MIN_HEAP_POINTER) return null;
        return createTs2Session(new Ts2Memory(reader, reader.moduleBase));
    },
};
