/**
 * Compiler-verified 64-bit RVAs and struct offsets for TimeSplitters 2 (`TimeSplitters2.exe`,
 * Homefront: The Revolution native x86_64 port + TS2 Redux v0.2.7 under Proton/Wine),
 * verified against PE64 RSDS CodeView GUID `8a9aa6d976cb69489e87c4330cf86369` (`ImageBase = 0x140000000`).
 */
export const TS2_OFFSETS = {
    rva: {
        chrPoolPtr: 0x2ee64c8,
        objectivesArrayPtr: 0x2f2c388,
        totalObjectivesCount: 0x2f2c390,
        pickupPoolPtr: 0x2f39828,
        pauseState: 0x2f9a234,
        localPlayerPtr: 0x3f1a388,
        currentLevelId: 0x3f27f54,
        gameTick: 0x3f2f7a4,
        gameMode: 0x3f2f94c,
        storyDifficulty: 0x3f2f954,
        modeFlags: 0x3f2f958,
    },
    player: {
        index: 0x04,
        posX: 0xfc,
        posY: 0x100,
        posZ: 0x104,
        yawDeg: 0x154,
        pitchDeg: 0x158,
        state: 0x164,
        entityPtr: 0x1c8,
        roomId: 0x2b8,
    },
    entity: {
        type: 0x10,
        roomId: 0x18, // 1-based portal section index (`1..N` in `.xbr` SectionInfo)
        posX: 0x6c,
        posY: 0x70,
        posZ: 0x74,
        chrPtr: 0x140,
        health: 0x204,
        maxHealth: 0x208,
    },
    chr: {
        stride: 0x1c60,
        slotCount: 70, // compiler-verified `mov ebx, 0x46` at `0x1410839a1` (`imul ebx, 0x1c60`)
        charId: 0x04,
        armor: 0x18,
        maxArmor: 0x1c,
        rightGunWeaponId: 0x110,
        leftGunWeaponId: 0x6b0,
        ownedWeaponsOffset: 0x1000, // int32[40]: non-zero at [i] => owns TS2_ITEM_IDS[i + 1]
        ownedWeaponsCount: 40,
        equippedWeaponId: 0x1930, // active weapon ID (1..40)
        entityPtr: 0x1a68,
    },
    objective: {
        stride: 0x30,
        stringId: 0x00,
        catEasy: 0x18,
        catNormal: 0x1c,
        catHard: 0x20,
        status: 0x24, // 1 = hidden incomplete, 2 = open/incomplete, 4 = failed, 5 = complete
    },
    pickupPool: {
        slotsOffset: 0x29e0,
        slotStride: 0x218,
        slotCount: 30,
        itemId: 0x00,
        ownerEntityPtr: 0x160,
    },
} as const;

/* PE RSDS CodeView GUIDs the offsets above were verified against (memory-offsets.md). */
export const TS2_SUPPORTED_BUILDS: ReadonlyMap<string, { region: string }> = new Map([
    ['8a9aa6d976cb69489e87c4330cf86369', { region: 'ts2-redux-hf2-win64' }],
]);

export type Ts2ProgressSpec =
    | { kind: 'direct'; objId: string; curRva: number; tgtRva?: number; fixedTarget?: number }
    | { kind: 'totalMinusRem'; objId: string; totalRva: number; remRva: number }
    | { kind: 'twoFlags'; objId: string; flagARva: number; flagBRva: number }
    | { kind: 'entityHealthZero'; objId: string; countRva: number; ptrArrayRva: number };

/**
 * Compiler-verified counted-objective getter RVAs disassembled directly from each Story setup's
 * `objective` table (`[obj + 0x08] = fnGetCurrent`, `[obj + 0x10] = fnGetTarget`) in `TimeSplitters2.exe`.
 */
export const TS2_OBJECTIVE_PROGRESS_SPECS: Record<number, Ts2ProgressSpec[]> = {
    // 1990 Siberia: Burn filing cabinets (obj_6) & Kill all zombie splitters (obj_7)
    35: [
        { kind: 'entityHealthZero', objId: 'obj_6', countRva: 0x3f277d0, ptrArrayRva: 0x3f277d8 },
        { kind: 'totalMinusRem', objId: 'obj_7', totalRva: 0x3f27808, remRva: 0x3f2780c },
    ],
    // 1932 Chicago: Destroy Big Tony's whisky barrels (obj_0) & Kill Big Tony's henchmen (obj_9)
    20: [
        { kind: 'direct', objId: 'obj_0', curRva: 0x3f27344, tgtRva: 0x3f27340 },
        { kind: 'direct', objId: 'obj_9', curRva: 0x3f27390, fixedTarget: 5 },
    ],
    // 1895 Notre Dame: Rescue the maidens (obj_0)
    34: [{ kind: 'direct', objId: 'obj_0', curRva: 0x3f27664, tgtRva: 0x3f27660 }],
    // 2280 Return to Planet X: Destroy gun turrets (obj_1)
    40: [{ kind: 'direct', objId: 'obj_1', curRva: 0x3f275f0, tgtRva: 0x3f275f4 }],
    // 2019 NeoTokyo: Collect research evidence (obj_2)
    38: [{ kind: 'twoFlags', objId: 'obj_2', flagARva: 0x3f276ec, flagBRva: 0x3f276f0 }],
    // 1853 Wild West: Destroy wanted posters (obj_1)
    32: [{ kind: 'direct', objId: 'obj_1', curRva: 0x3f272e4, tgtRva: 0x3f272e0 }],
    // 1972 Atom Smasher: Defuse time bombs (obj_1) & Extinguish fires (obj_4)
    31: [
        { kind: 'direct', objId: 'obj_1', curRva: 0x3f2789c, tgtRva: 0x3f27898 },
        { kind: 'direct', objId: 'obj_4', curRva: 0x3f278a0, fixedTarget: 3 },
    ],
    // 1920 Aztec Ruins: Defeat Stone Golems (obj_3)
    48: [{ kind: 'direct', objId: 'obj_3', curRva: 0x3f27530, tgtRva: 0x3f2752c }],
    // 2315 Robot Factory: Overload energy nodes (obj_2)
    41: [{ kind: 'entityHealthZero', objId: 'obj_2', countRva: 0x3f273f0, ptrArrayRva: 0x3f273c0 }],
    // 2401 Space Station: Activate self-destruct sequence (obj_0) & Destroy defense turrets (obj_1)
    39: [
        { kind: 'direct', objId: 'obj_0', curRva: 0x2f40e08, tgtRva: 0x2f40e04 },
        { kind: 'direct', objId: 'obj_1', curRva: 0x2f40e10, tgtRva: 0x2f40e0c },
    ],
};
