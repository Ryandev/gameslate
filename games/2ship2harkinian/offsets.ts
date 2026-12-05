/**
 * Compiler-verified 64-bit struct offsets for 2 Ship 2 Harkinian 4.0.2 (Keiichi Charlie, commit `acfd617`),
 * verified via `offsetof()` + `sizeof(SaveContext) === 47592` against `2s2h.elf` Build ID
 * `6d7eb1038a1eab8e024a0fa78c02b9ac4ccdff86`.
 */
export const TWOSHIP_OFFSETS_4_0_2 = {
    save: {
        entrance: 0x00,
        equippedMask: 0x04,
        isFirstCycle: 0x05,
        cutsceneIndex: 0x08,
        time: 0x0c,
        isNight: 0x10,
        day: 0x18,
        playerForm: 0x20,
        snowheadCleared: 0x21,
        newf: 0x24,
        resetCount: 0x2a,
        healthCapacity: 0x34,
        health: 0x36,
        magicLevel: 0x38,
        magic: 0x39,
        rupees: 0x3a,
        owlActivationFlags: 0x46,
        savedSceneId: 0x4a,
        equipsButtonItems: 0x4c,
        equipsMask: 0x6c,
        invItems: 0x70,
        invAmmo: 0xa0,
        invUpgrades: 0xb8,
        invQuestItems: 0xbc,
        invDungeonItems: 0xc0,
        invDungeonKeys: 0xca,
        invStrayFairies: 0xd4,
        permSceneFlags: 0xf8,
        permSceneStride: 0x1c,
        skullTokenCount: 0xec0,
        weekEventReg: 0xef8,
        saveType: 0x1034,
        fileNum: 0xad90,
        gameMode: 0xad98,
        magicCapacity: 0xb01e,
        cycleSceneFlags: 0xb058,
        cycleSceneStride: 0x14,
    },
    play: {
        stateFrames: 0x1b4,
        sceneId: 0x1c0,
        playerActorFirst: 0x2168,
        npcActorFirst: 0x2198,
        enemyActorFirst: 0x21b0,
        propActorFirst: 0x21c8,
        itemActionActorFirst: 0x21e0,
        bossActorFirst: 0x2210,
        actorFlagsChest: 0x2410,
        actorFlagsCollect: 0x241c,
        csState: 0x2580,
        pauseState: 0x17ae8,
        pauseDebug: 0x17aea,
        curRoomNum: 0x1a368,
    },
    actor: {
        id: 0x00,
        room: 0x03,
        params: 0x1c,
        worldPos: 0x24,
        health: 0xcb,
        shapeRotY: 0xd2,
        next: 0x158,
        update: 0x170,
    },
} as const;

/* What Player_InBlockingCsMode (z_player_lib.c) reads, from tools/probe-2ship.c compiled for x64
 * against 2Ship's headers at tag 4.0.2 (acfd617). The probe reproduces the table above
 * (sizeof(SaveContext) 47592, csState 0x2580, npc list 0x2198) before giving these. */
export const TWOSHIP_CONTROL_4_0_2 = {
    player: { stateFlags1: 0xc68, stateFlags3: 0xc70, csAction: 0x4c8 },
    play: { transitionTrigger: 0x1a5c1, transitionMode: 0x1ab32, isOverrideInputOn: 0x2518 },
    stateFlags1Blocking: 0x20000281,
    stateFlags3Blocking: 0x80,
    transTriggerStart: 0x14,
    transModeOff: 0,
} as const;

/* sizeof(PlayState) on that build (the same probe) */
export const TWOSHIP_PLAY_BYTES_4_0_2 = 0x1b2b0;

/* ELF build ids the offsets above were verified against (memory-offsets.md). */
export const TWOSHIP_SUPPORTED_BUILDS: ReadonlyMap<string, { region: string }> = new Map([
    ['6d7eb1038a1eab8e024a0fa78c02b9ac4ccdff86', { region: '2s2h-4.0.2-linux-x64' }],
]);
