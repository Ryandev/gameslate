import type { EnemyActor, GamePhase, GameState, NpcActor, ObjectiveStatus } from '@gameslate/sdk';
import { healthFraction, magicFraction, meterCounters, zeldaPosition } from '../zelda/live.js';
import { OOT_ITEM_IDS, OOT_QUEST_BITS, OOT_SCENE_IDS } from './ids.js';

/* What the memory source reads each tick, already split into plain fields (see source.ts). */
export interface SohRawSnapshot {
    timestamp: number;
    frame: number;
    gameMode: number;
    hasValidSave: boolean;
    questId: number;
    linkAge: number;
    sceneNum: number;
    roomId: number | undefined;
    pauseState: number;
    csState: number;
    /** builds that know where to look: a screen transition is running (Player_InBlockingCsMode) */
    inTransition?: boolean;
    /** builds that know where to look: the player has no control (a scripted scene, dying) */
    playerInCutscene?: boolean;
    sceneSetupIndex: number;
    health: number;
    healthCapacity: number;
    magicLevel: number;
    magic: number;
    magicCapacity: number;
    rupees: number;
    gsTokens: number;
    equippedButton0: number;
    invItems: number[];
    invEquipment: number;
    /** Distinguishes Biggoron's Sword (1) from the Giant's Knife (0); both set equipment bit 0x0004. */
    bgsFlag?: number;
    /** gSaveContext.gsFlags[6] as raw u32s (byte i = Gold Skulltula area i). */
    gsFlags?: number[];
    /** Per-scene SavedSceneFlags chest/collect words (index = scene number), merged with live flags. */
    sceneChest?: number[];
    sceneCollect?: number[];
    /** gSaveContext.itemGetInf[4] (u16). */
    itemGetInf?: number[];
    invUpgrades: number;
    questItems: number;
    dungeonItemsByte: number;
    smallKeys: number;
    chestFlags?: number;
    eventChkInf: number[];
    pos: { x: number; y: number; z: number } | null;
    yawU16: number;
    enemies?: EnemyActor[];
    npcs?: NpcActor[];
}

/* gSaveContext.gameMode */
const GAMEMODE_TITLE = 1;
const GAMEMODE_FILE_SELECT = 2;
const GAMEMODE_END_CREDITS = 3;
/* Scene setups 4+ are cutscene layers. */
const FIRST_CUTSCENE_SETUP = 4;
/* SoH's quest id */
const QUEST_MASTER = 1;
const QUEST_RANDOMIZER = 2;
const LINK_AGE_CHILD = 1;
const EMPTY_ITEM_SLOT = 0xff;
/* The dungeon scenes (Deku Tree .. Ganon's Castle) whose dungeon items show in the bag. */
const LAST_DUNGEON_SCENE = 0x0d;

/* gSaveContext.inventory.equipment bits → item ids (bit 0x0004 is handled with bgsFlag). */
const EQUIPMENT_BITS: ReadonlyArray<readonly [number, string]> = [
    [0x0010, 'deku_shield'],
    [0x0020, 'hylian_shield'],
    [0x0040, 'mirror_shield'],
    [0x0200, 'goron_tunic'],
    [0x0400, 'zora_tunic'],
    [0x2000, 'iron_boots'],
    [0x4000, 'hover_boots'],
];
const STRENGTH_ITEMS = ['gorons_bracelet', 'silver_gauntlets', 'golden_gauntlets'] as const;
const SCALE_ITEMS = ['silver_scale', 'golden_scale'] as const;
const DUNGEON_ITEM_BITS: ReadonlyArray<readonly [number, string]> = [
    [0x01, 'boss_key'],
    [0x02, 'compass'],
    [0x04, 'dungeon_map'],
];

function phaseFor(snap: SohRawSnapshot): GamePhase {
    if (snap.gameMode === GAMEMODE_TITLE) return 'title';
    if (snap.gameMode === GAMEMODE_FILE_SELECT || !snap.hasValidSave) return 'menu';
    if (snap.gameMode === GAMEMODE_END_CREDITS) return 'cutscene';
    if (snap.pauseState !== 0) return 'paused';
    if (snap.inTransition) return 'loading';
    /* the game's own answer when the build reads it: a new game's opening scene setup lasts
     * past its cutscene (Link's house), so the setup alone calls play a cutscene */
    if (snap.playerInCutscene !== undefined)
        return snap.csState !== 0 || snap.playerInCutscene ? 'cutscene' : 'in_stage';
    if (snap.csState !== 0 || snap.sceneSetupIndex >= FIRST_CUTSCENE_SETUP) return 'cutscene';
    return 'in_stage';
}

function variantFor(questId: number): 'randomizer' | 'master_quest' | 'vanilla' {
    if (questId === QUEST_RANDOMIZER) return 'randomizer';
    if (questId === QUEST_MASTER) return 'master_quest';
    return 'vanilla';
}

function addEquipment(items: Set<string>, snap: SohRawSnapshot): void {
    if (snap.invEquipment & 0x0001) items.add('kokiri_sword');
    if (snap.invEquipment & 0x0002) items.add('master_sword');
    /* Older bridges don't send bgsFlag; keep their previous behaviour. */
    if (snap.invEquipment & 0x0004)
        items.add(snap.bgsFlag === 0 ? 'giants_knife' : 'biggoron_sword');
    for (const [bit, id] of EQUIPMENT_BITS) if (snap.invEquipment & bit) items.add(id);
}

/* Upgrades: strength in bits 6..8, scale in bits 9..11 (z64item.h UpgradeType). */
function addUpgrades(items: Set<string>, invUpgrades: number): void {
    const strength = (invUpgrades >> 6) & 0x7;
    if (strength >= 1) items.add(STRENGTH_ITEMS[Math.min(strength, 3) - 1] ?? 'golden_gauntlets');
    const scale = (invUpgrades >> 9) & 0x7;
    if (scale >= 1) items.add(SCALE_ITEMS[Math.min(scale, 2) - 1] ?? 'golden_scale');
}

function inventoryFor(snap: SohRawSnapshot, equipped: string | null): Set<string> {
    const items = new Set<string>();
    for (const raw of snap.invItems) {
        const mapped = raw !== EMPTY_ITEM_SLOT ? OOT_ITEM_IDS[raw] : undefined;
        if (mapped) items.add(mapped);
    }
    if (countBottles(snap.invItems) > 0) items.add('bottle');
    addEquipment(items, snap);
    addUpgrades(items, snap.invUpgrades);
    for (const [bit, id] of OOT_QUEST_BITS) if ((snap.questItems >>> bit) & 1) items.add(id);
    if (snap.sceneNum >= 0 && snap.sceneNum <= LAST_DUNGEON_SCENE) {
        for (const [bit, id] of DUNGEON_ITEM_BITS) if (snap.dungeonItemsByte & bit) items.add(id);
    }
    if (equipped) items.add(equipped);
    return items;
}

function checkEventBit(eventChkInf: number[], flagHex: number): boolean {
    const word = eventChkInf[flagHex >> 4];
    return word !== undefined && ((word >> (flagHex & 0x0f)) & 1) !== 0;
}

function flagsFor(snap: SohRawSnapshot, items: Set<string>): Record<string, boolean> {
    const isChild = snap.linkAge === LINK_AGE_CHILD;
    const ev = (flagHex: number): boolean => checkEventBit(snap.eventChkInf, flagHex);
    return {
        is_child: isChild,
        is_adult: !isChild,
        age_child: isChild,
        age_adult: !isChild,
        showed_mido: ev(0x04),
        deku_tree_clear: ev(0x09) || items.has('kokiri_emerald'),
        zeldas_letter_obtained: ev(0x40) || items.has('zeldas_letter'),
        dodongo_opened: ev(0x23),
        dodongo_clear: ev(0x25) || items.has('goron_ruby'),
        king_zora_moved: ev(0x33),
        jabu_clear: ev(0x37) || items.has('zora_sapphire'),
        epona_obtained: ev(0x18),
        paid_keaton_mask: ev(0x8c),
        paid_skull_mask: ev(0x8d),
        paid_spooky_mask: ev(0x8e),
        paid_bunny_hood: ev(0x8f),
        has_boss_key: (snap.dungeonItemsByte & 0x01) !== 0,
    };
}

/* Quest objectives done once their item is held. */
const OBJECTIVE_ITEMS: ReadonlyArray<readonly [string, string]> = [
    ['emerald', 'kokiri_emerald'],
    ['ruby', 'goron_ruby'],
    ['sapphire', 'zora_sapphire'],
    ['forest_medallion', 'medallion_forest'],
    ['fire_medallion', 'medallion_fire'],
    ['water_medallion', 'medallion_water'],
    ['shadow_medallion', 'medallion_shadow'],
    ['spirit_medallion', 'medallion_spirit'],
];

function objectivesFor(items: Set<string>): Record<string, ObjectiveStatus> {
    return Object.fromEntries(
        OBJECTIVE_ITEMS.map(([id, item]) => [id, items.has(item) ? 'complete' : 'incomplete']),
    );
}

const FIRST_BOTTLE_ITEM = 0x14;
const LAST_BOTTLE_ITEM = 0x20;

function countBottles(invItems: readonly number[]): number {
    let count = 0;
    for (const raw of invItems) {
        if (raw >= FIRST_BOTTLE_ITEM && raw <= LAST_BOTTLE_ITEM) count++;
    }
    return count;
}

/*
 * v2 counters, decoded from already-sampled save fields (no extra memory reads):
 * healthCapacity is in 1/16 heart units; questItems bits 28..31 = loose Pieces of Heart;
 * upgrades: quiver<<0, bomb bag<<3, wallet<<12 (2 bits), bullet bag<<14 (z64item.h UpgradeType).
 */
function countersFor(snap: SohRawSnapshot): Record<string, number> {
    return {
        ...meterCounters(snap),
        rupees: Math.max(0, snap.rupees),
        smallKeys: Math.max(0, snap.smallKeys),
        skulltulas: Math.max(0, snap.gsTokens),
        heartContainers: Math.max(0, Math.floor(snap.healthCapacity / 16)),
        heartPieces: (snap.questItems >>> 28) & 0xf,
        bottlesOwned: countBottles(snap.invItems),
        quiverTier: snap.invUpgrades & 0x7,
        bombBagTier: (snap.invUpgrades >> 3) & 0x7,
        walletTier: (snap.invUpgrades >> 12) & 0x3,
        bulletBagTier: (snap.invUpgrades >> 14) & 0x7,
        isAdult: snap.linkAge === LINK_AGE_CHILD ? 0 : 1,
    };
}

/** u32 words → little-endian bytes (byte i of the result is what `{ bit: { index: i } }` reads). */
function wordsToBytes(words: number[]): number[] {
    return words.flatMap(w => [w & 0xff, (w >>> 8) & 0xff, (w >>> 16) & 0xff, (w >>> 24) & 0xff]);
}

/**
 * v2 flag sets. `chests` / `collect` are every scene's SavedSceneFlags word flattened, 4 bytes per
 * scene: chest flag f of scene n is byte n*4 + (f >> 3), mask 1 << (f & 7). A set is only present
 * when it was actually read, so conditions on it stay `unknown` with old launch wrappers.
 */
function buildFlagSets(snap: SohRawSnapshot): Record<string, number[]> {
    const sets: Record<string, number[]> = {};
    if (snap.gsFlags) sets['gs'] = wordsToBytes(snap.gsFlags);
    if (snap.sceneChest) sets['chests'] = wordsToBytes(snap.sceneChest);
    if (snap.sceneCollect) sets['collect'] = wordsToBytes(snap.sceneCollect);
    if (snap.itemGetInf) {
        sets['itemGetInf'] = snap.itemGetInf.flatMap(w => [w & 0xff, (w >>> 8) & 0xff]);
    }
    return sets;
}

const nonZeroWords = (words: number[] | undefined, key: (i: number) => string) =>
    Object.fromEntries((words ?? []).flatMap((w, i) => (w ? [[key(i), w >>> 0]] : [])));

/* @deprecated v1 bag: the pre-v3 UI still reads these keys; removed once it's gone. */
function legacyStats(
    snap: SohRawSnapshot,
    counters: Record<string, number>,
): Record<string, number> {
    return {
        health: healthFraction(snap.health, snap.healthCapacity),
        magic: magicFraction(snap.magicLevel, snap.magic, snap.magicCapacity),
        ...counters,
        ...(snap.chestFlags !== undefined ? { chestFlags: snap.chestFlags } : {}),
        ...(snap.gsFlags
            ? Object.fromEntries(snap.gsFlags.map((w, i) => [`gsFlags${i}`, w >>> 0]))
            : {}),
        ...nonZeroWords(snap.sceneChest, i => `sc${i}ch`),
        ...nonZeroWords(snap.sceneCollect, i => `sc${i}co`),
        ...(snap.itemGetInf
            ? Object.fromEntries(snap.itemGetInf.map((w, i) => [`itemGetInf${i}`, w]))
            : {}),
        ...(snap.sceneChest ? { sceneNum: snap.sceneNum } : {}),
    };
}

function locationFor(phase: GamePhase, sceneNum: number): string {
    if (phase === 'title' || phase === 'menu') return 'file_select';
    return OOT_SCENE_IDS[sceneNum] ?? `scene_0x${sceneNum.toString(16)}`;
}

export function decodeSohSnapshot(snap: SohRawSnapshot): GameState {
    const phase = phaseFor(snap);
    const equipped = OOT_ITEM_IDS[snap.equippedButton0] ?? null;
    const items = inventoryFor(snap, equipped);
    const counters = countersFor(snap);
    return {
        phase,
        provenance: { source: 'ram', asOf: snap.timestamp, frame: snap.frame },
        locationId: locationFor(phase, snap.sceneNum),
        difficulty: snap.questId === QUEST_MASTER ? 'master_quest' : 'normal',
        variant: variantFor(snap.questId),
        position: zeldaPosition(snap.pos, snap.yawU16, snap.roomId, phase),
        ...(snap.enemies !== undefined ? { enemies: snap.enemies } : {}),
        ...(snap.npcs !== undefined ? { npcs: snap.npcs } : {}),
        counters,
        flagSets: buildFlagSets(snap),
        stats: legacyStats(snap, counters),
        inventory: Array.from(items),
        equipped,
        objectives: objectivesFor(items),
        flags: flagsFor(snap, items),
    };
}
