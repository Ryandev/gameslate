import type { EnemyActor, GamePhase, GameState, NpcActor, ObjectiveStatus } from '@gameslate/sdk';
import { healthFraction, magicFraction, meterCounters, zeldaPosition } from '../zelda/live.js';
import { MM_ITEM_IDS, MM_QUEST_BITS, MM_SCENE_IDS } from './ids.js';

/* What the memory source reads each tick, already split into plain fields (see source.ts). */
export interface TwoShipRawSnapshot {
    timestamp: number;
    frame: number;
    gameMode: number;
    hasValidSave: boolean;
    saveType: number;
    isFirstCycle: number;
    day: number;
    isNight: number;
    timeU16?: number;
    playerForm: number;
    equippedMask: number;
    sceneId: number;
    roomId: number | undefined;
    pauseState: number;
    csState: number;
    /** builds that know where to look: a screen transition is running (Player_InBlockingCsMode) */
    inTransition?: boolean;
    /** builds that know where to look: the player has no control (a scripted scene, dying) */
    playerInCutscene?: boolean;
    health: number;
    healthCapacity: number;
    magicLevel: number;
    magic: number;
    magicCapacity: number;
    rupees: number;
    equipsMask: number;
    equippedBtn0: number;
    invItems: number[];
    invUpgrades?: number;
    owlActivationFlags?: number;
    skullTokenCount?: number;
    dungeonFairies?: [number, number, number, number];
    questItems: number;
    dungeonItemsByte: number;
    smallKeys: number;
    strayFairies: number;
    chestFlags?: number;
    collectFlags0?: number;
    weekEventReg: number[];
    pos: { x: number; y: number; z: number } | null;
    yawU16: number;
    enemies?: EnemyActor[];
    npcs?: NpcActor[];
}

/* gSaveContext.gameMode */
const GAMEMODE_TITLE = 1;
const GAMEMODE_FILE_SELECT = 2;
const GAMEMODE_END_CREDITS = 3;
const SAVETYPE_RANDOMIZER = 1;
const EMPTY_ITEM_SLOT = 0xff;
/* PlayerForm values */
const FORM_FIERCE_DEITY = 0;
const FORM_GORON = 1;
const FORM_ZORA = 2;
const FORM_DEKU = 3;
const FORM_HUMAN = 4;
/* A transformation form shows its mask as the equipped item; human shows the B button. */
const FORM_MASKS: ReadonlyMap<number, string> = new Map([
    [FORM_DEKU, 'deku_mask'],
    [FORM_GORON, 'goron_mask'],
    [FORM_ZORA, 'zora_mask'],
    [FORM_FIERCE_DEITY, 'fierce_deity_mask'],
]);
const SWORDS = ['kokiri_sword', 'razor_sword', 'gilded_sword'] as const;
const SHIELDS = ['heros_shield', 'mirror_shield'] as const;
const DUNGEON_ITEM_BITS: ReadonlyArray<readonly [number, string]> = [
    [0x01, 'boss_key'],
    [0x02, 'compass'],
    [0x04, 'dungeon_map'],
];
/* Inventory slots 18..23 hold the bottles. */
const BOTTLE_SLOTS = [18, 24] as const;
const MIN_HEART_CONTAINERS = 3;
const HEALTH_UNITS_PER_HEART = 0x10;
/* Scene ids of the two Spider Houses, whose skulltula counts share skullTokenCount. */
const SCENE_SWAMP_SPIDER_HOUSE = 0x27;
const SCENE_OCEAN_SPIDER_HOUSE = 0x28;
const MINUTES_PER_DAY = 1440;
const U16_RANGE = 65536;

function phaseFor(snap: TwoShipRawSnapshot): GamePhase {
    if (snap.gameMode === GAMEMODE_TITLE) return 'title';
    if (snap.gameMode === GAMEMODE_FILE_SELECT || !snap.hasValidSave) return 'menu';
    if (snap.gameMode === GAMEMODE_END_CREDITS) return 'cutscene';
    if (snap.pauseState !== 0) return 'paused';
    if (snap.inTransition) return 'loading';
    if (snap.csState !== 0 || snap.playerInCutscene) return 'cutscene';
    return 'in_stage';
}

function locationFor(phase: GamePhase, sceneId: number): string {
    if (phase === 'title' || phase === 'menu') return 'file_select';
    return MM_SCENE_IDS[sceneId] ?? `scene_0x${sceneId.toString(16)}`;
}

/* equips.equipment: sword in the low nibble, shield in the next (1-based). */
function addSwordAndShield(items: Set<string>, equipsMask: number): void {
    const sword = SWORDS[(equipsMask & 0x0f) - 1];
    if (sword) items.add(sword);
    const shield = SHIELDS[((equipsMask >> 4) & 0x0f) - 1];
    if (shield) items.add(shield);
}

function inventoryFor(snap: TwoShipRawSnapshot, equipped: string | null): Set<string> {
    const items = new Set<string>();
    for (const raw of snap.invItems) {
        const mapped = raw !== EMPTY_ITEM_SLOT ? MM_ITEM_IDS[raw] : undefined;
        if (mapped) items.add(mapped);
    }
    addSwordAndShield(items, snap.equipsMask);
    for (const [bit, id] of MM_QUEST_BITS) if ((snap.questItems >>> bit) & 1) items.add(id);
    for (const [bit, id] of DUNGEON_ITEM_BITS) if (snap.dungeonItemsByte & bit) items.add(id);
    if (equipped) items.add(equipped);
    return items;
}

function flagsFor(snap: TwoShipRawSnapshot, items: Set<string>): Record<string, boolean> {
    const week = (idx: number, mask: number): boolean =>
        ((snap.weekEventReg[idx] ?? 0) & mask) !== 0;
    return {
        first_cycle: snap.isFirstCycle !== 0 && !items.has('ocarina_of_time'),
        is_night: snap.isNight !== 0,
        form_human: snap.playerForm === FORM_HUMAN,
        form_deku: snap.playerForm === FORM_DEKU,
        form_goron: snap.playerForm === FORM_GORON,
        form_zora: snap.playerForm === FORM_ZORA,
        form_fierce_deity: snap.playerForm === FORM_FIERCE_DEITY,
        saved_koume: week(12, 0x08),
        clock_town_fairy: week(8, 0x80),
        powder_keg_certified: week(18, 0x80),
        woodfall_cleared: week(20, 0x02) || items.has('remains_odolwa'),
        snowhead_cleared: week(33, 0x80) || items.has('remains_goht'),
        great_bay_cleared: week(55, 0x80) || items.has('remains_gyorg'),
        has_boss_key: (snap.dungeonItemsByte & 0x01) !== 0,
        has_compass: (snap.dungeonItemsByte & 0x02) !== 0,
        has_dungeon_map: (snap.dungeonItemsByte & 0x04) !== 0,
    };
}

const OBJECTIVE_ITEMS: ReadonlyArray<readonly [string, string]> = [
    ['ocarina_reclaimed', 'ocarina_of_time'],
    ['odolwa', 'remains_odolwa'],
    ['goht', 'remains_goht'],
    ['gyorg', 'remains_gyorg'],
    ['twinmold', 'remains_twinmold'],
];

function objectivesFor(items: Set<string>): Record<string, ObjectiveStatus> {
    return Object.fromEntries(
        OBJECTIVE_ITEMS.map(([id, item]) => [id, items.has(item) ? 'complete' : 'incomplete']),
    );
}

function fairyCounters(fairies: TwoShipRawSnapshot['dungeonFairies']): Record<string, number> {
    if (!fairies) return {};
    return {
        fairiesWoodfall: fairies[0],
        fairiesSnowhead: fairies[1],
        fairiesGreatBay: fairies[2],
        fairiesStoneTower: fairies[3],
    };
}

/* skullTokenCount packs Swamp (high u16) and Ocean (low u16); `skulltulas` is the current house's. */
function skulltulaCounters(snap: TwoShipRawSnapshot): Record<string, number> {
    if (snap.skullTokenCount === undefined) return {};
    const swampSkulltulas = (snap.skullTokenCount >>> 16) & 0xffff;
    const oceanSkulltulas = snap.skullTokenCount & 0xffff;
    const here: Record<string, number> =
        snap.sceneId === SCENE_SWAMP_SPIDER_HOUSE
            ? { skulltulas: swampSkulltulas }
            : snap.sceneId === SCENE_OCEAN_SPIDER_HOUSE
              ? { skulltulas: oceanSkulltulas }
              : {};
    return { swampSkulltulas, oceanSkulltulas, ...here };
}

/* v2 counters (numbers the catalogue's counters and conditions read) */
function countersFor(snap: TwoShipRawSnapshot): Record<string, number> {
    const upg = snap.invUpgrades ?? 0;
    return {
        ...meterCounters(snap),
        rupees: Math.max(0, snap.rupees),
        smallKeys: Math.max(0, snap.smallKeys),
        strayFairies: Math.max(0, snap.strayFairies),
        heartContainers: Math.max(
            MIN_HEART_CONTAINERS,
            Math.floor(Math.max(0, snap.healthCapacity) / HEALTH_UNITS_PER_HEART),
        ),
        heartPieces: (snap.questItems >>> 28) & 0x0f,
        bottlesOwned: snap.invItems.slice(...BOTTLE_SLOTS).filter(v => v !== EMPTY_ITEM_SLOT)
            .length,
        quiverTier: upg & 0x07,
        bombBagTier: (upg >>> 3) & 0x07,
        walletTier: (upg >>> 12) & 0x03,
        ...fairyCounters(snap.dungeonFairies),
        ...skulltulaCounters(snap),
        ...(snap.timeU16 !== undefined
            ? { clockMinutes: Math.floor(((snap.timeU16 & 0xffff) * MINUTES_PER_DAY) / U16_RANGE) }
            : {}),
    };
}

/* sOwlWarpEntrancesForMods bits 0..9 as two little-endian bytes */
function owlFlagSets(owls: number | undefined): Pick<GameState, 'flagSets'> {
    return owls === undefined ? {} : { flagSets: { owls: [owls & 0xff, (owls >>> 8) & 0x03] } };
}

/* @deprecated v1 bag: the pre-v3 UI still reads these keys; removed once it's gone. */
function legacyStats(
    snap: TwoShipRawSnapshot,
    counters: Record<string, number>,
): Record<string, number> {
    return {
        health: healthFraction(snap.health, snap.healthCapacity),
        magic: magicFraction(snap.magicLevel, snap.magic, snap.magicCapacity),
        ...counters,
        ...(snap.owlActivationFlags !== undefined
            ? { owlFlags: snap.owlActivationFlags & 0x3ff }
            : {}),
        ...(snap.chestFlags !== undefined ? { chestFlags: snap.chestFlags } : {}),
        ...(snap.collectFlags0 !== undefined ? { collectFlags0: snap.collectFlags0 } : {}),
    };
}

export function decodeTwoShipSnapshot(snap: TwoShipRawSnapshot): GameState {
    const phase = phaseFor(snap);
    const day = Math.max(1, Math.min(3, snap.day || 1));
    const equipped = FORM_MASKS.get(snap.playerForm) ?? MM_ITEM_IDS[snap.equippedBtn0] ?? null;
    const items = inventoryFor(snap, equipped);
    const counters = countersFor(snap);
    return {
        phase,
        provenance: { source: 'ram', asOf: snap.timestamp, frame: snap.frame },
        locationId: locationFor(phase, snap.sceneId),
        difficulty: snap.isNight ? `night_${day}` : `day_${day}`,
        variant: snap.saveType === SAVETYPE_RANDOMIZER ? 'randomizer' : 'vanilla',
        position: zeldaPosition(snap.pos, snap.yawU16, snap.roomId, phase),
        ...(snap.enemies !== undefined ? { enemies: snap.enemies } : {}),
        ...(snap.npcs !== undefined ? { npcs: snap.npcs } : {}),
        counters,
        ...owlFlagSets(snap.owlActivationFlags),
        stats: legacyStats(snap, counters),
        inventory: Array.from(items),
        equipped,
        objectives: objectivesFor(items),
        flags: flagsFor(snap, items),
    };
}
