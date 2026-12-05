/**
 * Compiler-verified 64-bit struct offsets for Ship of Harkinian 9.1.2 (Copper Charlie, commit `0dc6989`),
 * verified via `offsetof()` + `sizeof(SaveContext) === 138240` against `soh.elf` Build ID
 * `0cd3fd52dd8834afa2fee593e555cb3ea893fab2`.
 */
export const SOH_OFFSETS_9_1_2 = {
    save: {
        entranceIndex: 0x00,
        linkAge: 0x04,
        cutsceneIndex: 0x08,
        dayTime: 0x0c,
        nightFlag: 0x10,
        newf: 0x1c,
        healthCapacity: 0x2e,
        health: 0x30,
        magicLevel: 0x32,
        magic: 0x33,
        rupees: 0x34,
        bgsFlag: 0x3e, // 1 = Biggoron's Sword, 0 = Giant's Knife (same equipment bit)
        savedSceneNum: 0x76,
        equipsButtonItems: 0x78,
        equipsMask: 0x88,
        invItems: 0x8c,
        invAmmo: 0xa4,
        invEquipment: 0xb4,
        invUpgrades: 0xb8,
        invQuestItems: 0xbc,
        invDungeonItems: 0xc0,
        invDungeonKeys: 0xd4,
        invGsTokens: 0xe8,
        gsFlags: 0xeb4, // s32 gsFlags[6]; offsetof verified with probe_soh against SoH 9.1.2 headers
        sceneFlags: 0xec,
        sceneFlagsStride: 0x1c,
        eventChkInf: 0xeec,
        // SavedSceneFlags fields within each 0x1c-stride entry (offsetof-verified): chest +0x0, collect +0xc
        sceneFlagsChest: 0x0,
        sceneFlagsCollect: 0xc,
        itemGetInf: 0xf08,
        fileNum: 0x1370,
        gameMode: 0x1378,
        sceneSetupIndex: 0x137c,
        magicCapacity: 0x1414,
        shipQuestId: 0x21af0,
    },
    play: {
        stateFrames: 0x1b4,
        sceneNum: 0x1c0,
        playerActorHead: 0x21f8,
        npcActorHead: 0x2218,
        enemyActorHead: 0x2228,
        propActorHead: 0x2238,
        itemActionActorHead: 0x2248,
        bossActorHead: 0x2268,
        actorFlagsChest: 0x2350,
        actorFlagsCollect: 0x235c, // live collectible flags of the current scene (offsetof-verified)
        csState: 0x23a8,
        pauseState: 0x1ba00,
        curRoomNum: 0x20e50,
    },
    actor: {
        id: 0x00,
        room: 0x03,
        params: 0x1c,
        worldPos: 0x24,
        health: 0xc3,
        shapeRotY: 0xca,
        next: 0x150,
        update: 0x168,
    },
} as const;

/* What Player_InBlockingCsMode (z_player_lib.c) reads, from tools/probe-soh.c compiled for x64
 * against SoH's headers at tag 9.1.2 (0dc6989). The probe reproduces the table above
 * (sizeof(SaveContext) 138240, csState 0x23a8, npc list 0x2218) before giving these. */
export const SOH_CONTROL_9_1_2 = {
    player: { stateFlags1: 0x7f0, stateFlags3: 0x812, csAction: 0x518 },
    play: { transitionTrigger: 0x21061 },
    /* PLAYER_STATE1_DEAD | _IN_CUTSCENE | _LOADING */
    stateFlags1Blocking: 0x20000081,
    stateFlags3Blocking: 0x80,
    transTriggerStart: 0x14,
} as const;

/* ELF build ids the offsets above were verified against (memory-offsets.md). */
export const SOH_SUPPORTED_BUILDS: ReadonlyMap<string, { region: string }> = new Map([
    ['0cd3fd52dd8834afa2fee593e555cb3ea893fab2', { region: 'soh-9.1.2-linux-x64' }],
]);
