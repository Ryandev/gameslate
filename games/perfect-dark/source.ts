import type { Bytes } from '@gameslate/sdk';
import type { GamePlugin, GameMemory, PluginSession } from '@gameslate/sdk/plugin';
import { seqlockSample } from '@gameslate/sdk/plugin';
import type { PdRawChr } from './actors.js';
import type { PerfectDarkRawSnapshot } from './decode.js';
import { decodePerfectDarkSnapshot } from './decode.js';
import { PD_STRUCT_OFFSETS_514BF7A as O, PD_SUPPORTED_BUILDS } from './offsets.js';

type Snapshot = Omit<PerfectDarkRawSnapshot, 'timestamp' | 'frame'>;
type PlayerFields = Pick<
    Snapshot,
    | 'pauseMode'
    | 'health'
    | 'armour'
    | 'pos'
    | 'thetaDeg'
    | 'roomId'
    | 'equippedWeaponNum'
    | 'weaponNums'
>;

/* Bytes read per struct: enough to cover every offset used from it. */
const GVARS_BYTES = 0x600;
const PLAYER_BYTES = 0x1d00;
const PROP_BYTES = 0x58;
const INVITEM_BYTES = 0x20;
const GUNHELD_SLOTS = 10;
const GUNHELD_STRIDE = 12;
const MAX_INVENTORY_ITEMS = 32;
const MAX_OBJECTIVES = 10;
const MAX_CHR_SLOTS = 256;
/* invitem.type values that carry a weapon number. */
const INVITEMTYPE_WEAP = 1;
const INVITEMTYPE_DUAL = 3;
/* Pointers below this are null-ish, never a heap list head. */
const MIN_HEAP_POINTER = 0x10000n;
/* The player struct is rebuilt while a stage loads; wait for the stage number to settle. */
const STABLE_STAGE_TICKS = 2;

/* A player still loading in: defaults the decoder treats as "nothing known yet". */
const NO_PLAYER: PlayerFields = {
    pauseMode: 0,
    health: 1,
    armour: 0,
    pos: null,
    thetaDeg: 0,
    roomId: undefined,
    equippedWeaponNum: 1,
    weaponNums: [],
};

interface Symbols {
    gVars: bigint;
    stageNum: bigint;
    stageFlags: bigint | null;
    difficulty: bigint | null;
    objStatuses: bigint | null;
    objLastIdx: bigint | null;
    chrSlots: bigint | null;
    numChrSlots: bigint | null;
}

const readI32 = (reader: GameMemory, at: bigint | null): number | undefined =>
    at ? reader.read(at, 4)?.readInt32LE(0) : undefined;

/* The circular player->weapons list, which also holds gadgets and briefcases. */
export function readInventoryList(reader: GameMemory, head: bigint): number[] {
    const nums: number[] = [];
    if (head <= MIN_HEAP_POINTER) return nums;
    const visited = new Set<bigint>();
    let cur = head;
    for (let step = 0; step < MAX_INVENTORY_ITEMS; step++) {
        if (visited.has(cur) || !reader.isValidRange(cur, INVITEM_BYTES)) break;
        visited.add(cur);
        const item = reader.read(cur, INVITEM_BYTES);
        if (!item) break;
        const type = item.readInt32LE(O.invitem.type);
        const wnum =
            type === INVITEMTYPE_WEAP
                ? item.readInt16LE(O.invitem.weap_weapon1)
                : type === INVITEMTYPE_DUAL
                  ? item.readInt32LE(O.invitem.weap_weapon1)
                  : 0;
        if (wnum > 0) nums.push(wnum);
        const next = item.readBigUInt64LE(O.invitem.next);
        if (next === 0n || next === head) break;
        cur = next;
    }
    return nums;
}

function readGunheld(player: Bytes): number[] {
    const nums: number[] = [];
    for (let g = 0; g < GUNHELD_SLOTS; g++) {
        const w1 = player.readInt32LE(O.player.gunheldarr + g * GUNHELD_STRIDE);
        if (w1 > 0) nums.push(w1);
    }
    return nums;
}

function readProp(reader: GameMemory, propPtr: bigint): Pick<Snapshot, 'pos' | 'roomId'> | null {
    if (!reader.isValidRange(propPtr, PROP_BYTES)) return null;
    const prop = reader.read(propPtr, PROP_BYTES);
    if (!prop) return null;
    const room = prop.readInt16LE(O.prop.rooms);
    return {
        pos: {
            x: prop.readFloatLE(O.prop.pos + 0),
            y: prop.readFloatLE(O.prop.pos + 4),
            z: prop.readFloatLE(O.prop.pos + 8),
        },
        roomId: room >= 0 ? room : undefined,
    };
}

function readPlayer(reader: GameMemory, playerPtr: bigint): PlayerFields {
    if (!reader.isValidRange(playerPtr, PLAYER_BYTES)) return NO_PLAYER;
    const p = reader.read(playerPtr, PLAYER_BYTES);
    if (!p) return NO_PLAYER;
    const floorRoom = p.readInt16LE(O.player.floorroom);
    const prop = readProp(reader, p.readBigUInt64LE(O.player.prop));
    return {
        pauseMode: p.readInt32LE(O.player.pausemode),
        health: p.readFloatLE(O.player.bondhealth),
        armour: p.readFloatLE(O.player.apparentarmour),
        thetaDeg: p.readFloatLE(O.player.vv_theta),
        equippedWeaponNum: p.readInt8(O.player.gunctrl_weaponnum),
        weaponNums: [
            ...readGunheld(p),
            ...readInventoryList(reader, p.readBigUInt64LE(O.player.weapons)),
        ],
        pos: prop?.pos ?? null,
        /* The prop's room wins over the floor room when it has one. */
        roomId: prop?.roomId ?? (floorRoom >= 0 ? floorRoom : undefined),
    };
}

function readObjectives(reader: GameMemory, syms: Symbols): number[] {
    const lastIdx = readI32(reader, syms.objLastIdx) ?? -1;
    const count = Math.max(0, Math.min(MAX_OBJECTIVES, lastIdx + 1));
    if (!syms.objStatuses || count === 0) return [];
    const buf = reader.read(syms.objStatuses, count * 4);
    if (!buf) return [];
    return Array.from({ length: count }, (_, i) => buf.readUInt32LE(i * 4));
}

function readOneChrSlot(
    reader: GameMemory,
    slots: NonNullable<ReturnType<GameMemory['read']>>,
    at: number,
    playerPropPtr: bigint,
): PdRawChr | null {
    const chrnum = slots.readInt16LE(at + O.chrdata.chrnum);
    const propPtr = slots.readBigUInt64LE(at + O.chrdata.prop);
    const modelPtr = slots.readBigUInt64LE(at + O.chrdata.model);
    if (chrnum < 0 || modelPtr <= MIN_HEAP_POINTER || propPtr <= MIN_HEAP_POINTER) return null;
    if (propPtr === playerPropPtr || !reader.isValidRange(propPtr, PROP_BYTES)) return null;
    const prop = reader.read(propPtr, PROP_BYTES);
    if (!prop) return null;
    const propRoom = prop.readInt16LE(O.prop.rooms);
    const floorRoom = slots.readInt16LE(at + O.chrdata.floorroom);
    const roomId = propRoom >= 0 ? propRoom : floorRoom >= 0 ? floorRoom : undefined;
    return {
        chrnum,
        headnum: slots.readInt8(at + O.chrdata.headnum),
        actionType: slots.readInt8(at + O.chrdata.actiontype),
        bodynum: slots.readInt16LE(at + O.chrdata.bodynum),
        hidden: slots.readUInt32LE(at + O.chrdata.hidden),
        hidden2: slots.readUInt16LE(at + O.chrdata.hidden2),
        chrflags: slots.readUInt32LE(at + O.chrdata.chrflags),
        team: slots.readUInt8(at + O.chrdata.team),
        propType: prop.readUInt8(O.prop.type),
        pos: {
            x: prop.readFloatLE(O.prop.pos + 0),
            y: prop.readFloatLE(O.prop.pos + 4),
            z: prop.readFloatLE(O.prop.pos + 8),
        },
        ...(roomId !== undefined ? { roomId } : {}),
    };
}

/** Reads `g_ChrSlots[0..g_NumChrSlots)` (`chr.c`), skipping Joanna's own prop. */
export function readChrSlots(
    reader: GameMemory,
    chrSlotsSym: bigint | null,
    numChrSlotsSym: bigint | null,
    playerPropPtr = 0n,
): PdRawChr[] | undefined {
    if (!chrSlotsSym || !numChrSlotsSym) return undefined;
    const count = readI32(reader, numChrSlotsSym) ?? 0;
    const slotsPtr = reader.read(chrSlotsSym, 8)?.readBigUInt64LE(0) ?? 0n;
    const totalBytes = count * O.chrdata.size;
    if (count <= 0 || count > MAX_CHR_SLOTS || slotsPtr <= MIN_HEAP_POINTER) return [];
    if (!reader.isValidRange(slotsPtr, totalBytes)) return [];
    const slots = reader.read(slotsPtr, totalBytes);
    if (!slots) return [];
    const out: PdRawChr[] = [];
    for (let i = 0; i < count; i++) {
        const chr = readOneChrSlot(reader, slots, i * O.chrdata.size, playerPropPtr);
        if (chr) out.push(chr);
    }
    return out;
}

function createPdSession(reader: GameMemory, syms: Symbols): PluginSession {
    let lastStage = -1;
    let stableStageTicks = 0;

    const readFrame = (): number | null =>
        reader.read(syms.gVars + BigInt(O.g_vars.lvframenum), 4)?.readInt32LE(0) ?? null;

    const readSnapshot = (): Snapshot | null => {
        const gvars = reader.read(syms.gVars, GVARS_BYTES);
        const stageBuf = reader.read(syms.stageNum, 4);
        if (!gvars || !stageBuf) return null;
        const stageNum = stageBuf.readInt32LE(0);
        stableStageTicks = stageNum === lastStage ? stableStageTicks + 1 : 0;
        lastStage = stageNum;
        const playerPtr = gvars.readBigUInt64LE(O.g_vars.currentplayer);
        const stageStable = stableStageTicks >= STABLE_STAGE_TICKS;
        const playerPropPtr =
            stageStable && reader.isValidRange(playerPtr, PLAYER_BYTES)
                ? (reader.read(playerPtr, PLAYER_BYTES)?.readBigUInt64LE(O.player.prop) ?? 0n)
                : 0n;
        const chrs = stageStable
            ? readChrSlots(reader, syms.chrSlots, syms.numChrSlots, playerPropPtr)
            : undefined;
        return {
            stageNum,
            difficulty: readI32(reader, syms.difficulty) ?? 0,
            stageFlags: syms.stageFlags
                ? (reader.read(syms.stageFlags, 4)?.readUInt32LE(0) ?? 0)
                : 0,
            tickMode: gvars.readInt32LE(O.g_vars.tickmode),
            inCutscene: gvars.readInt32LE(O.g_vars.in_cutscene),
            ...(stageStable ? readPlayer(reader, playerPtr) : NO_PLAYER),
            ...(chrs !== undefined ? { chrs } : {}),
            objectiveStatuses: readObjectives(reader, syms),
        };
    };

    return {
        poll() {
            reader.refreshMappings();
            const sampled = seqlockSample(readFrame, readSnapshot);
            if (!sampled) return null;
            return decodePerfectDarkSnapshot({
                timestamp: Date.now(),
                frame: sampled.frame,
                ...sampled.value,
            });
        },
        /* nothing of its own to release: the core closes the game's memory */
        close: () => undefined,
    };
}

export const perfectDarkPlugin: GamePlugin = {
    gameId: 'perfect-dark',
    stateSchemaVersion: 1,
    capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
    supportedBuildIds: PD_SUPPORTED_BUILDS,
    executableHints: [
        'pd.pal.x86_64',
        'pd.pal.x86_64.bin',
        'pd.x86_64',
        'pd.x86_64.bin',
        'pd.jpn.x86_64',
    ],

    createSession(reader) {
        const gVars = reader.resolveSymbol('g_Vars');
        const stageNum = reader.resolveSymbol('g_StageNum');
        if (!gVars || !stageNum) return null;
        return createPdSession(reader, {
            gVars,
            stageNum,
            stageFlags: reader.resolveSymbol('g_StageFlags'),
            difficulty: reader.resolveSymbol('g_Difficulty'),
            objStatuses: reader.resolveSymbol('g_ObjectiveStatuses'),
            objLastIdx: reader.resolveSymbol('g_ObjectiveLastIndex'),
            chrSlots: reader.resolveSymbol('g_ChrSlots'),
            numChrSlots: reader.resolveSymbol('g_NumChrSlots'),
        });
    },
};
