/**
 * Majora's Mask on the N64, US (ROM header NZSE, version 0). Struct offsets come from
 * `tools/probe-mm-n64.c` compiled against the zeldaret/mm decompilation (commit c632c7a) for
 * the MIPS o32 ABI, with `sizeof(SaveContext) == 0x48e8` (the header's "0x48C8" predates its last
 * two fields), `sizeof(PlayState) == 0x19258` and `sizeof(Actor) == 0x144`. That checkout's
 * `make` builds the n64-us ROM byte-identical to the decompressed US cartridge (md5
 * f46493eaa0628827dbd6ad3ecd8d65d6; the cartridge itself is 2a0a8acb61538235bc1094d297fb6556),
 * so its symbol map gives the addresses below. Memory-offsets rule:
 * .claude/rules/memory-offsets.md.
 */
export const MM_N64_SYMBOLS = {
    gSaveContext: 0x801ef670n,
    /* z_camera.c: Camera_Init sets it to the PlayState it starts in; never cleared */
    sCamPlayState: 0x801edc28n,
    /* GameState.main while gameplay runs: how a stale sCamPlayState is told apart */
    Play_Main: 0x80168f64,
} as const;

/* Named as in 2Ship's table (offsets.ts) so one reader serves both; the save proper is laid out
 * the same on both, the tail, PlayState and Actor are not. */
export const MM_N64_OFFSETS = {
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
        equipsMask: 0x6c, // equips.equipment
        invItems: 0x70,
        invAmmo: 0xa0,
        invUpgrades: 0xb8,
        invQuestItems: 0xbc,
        invDungeonItems: 0xc0,
        invDungeonKeys: 0xca,
        invStrayFairies: 0xd4,
        permSceneFlags: 0xf8, // permanentSceneFlags
        permSceneStride: 0x1c,
        skullTokenCount: 0xec0,
        weekEventReg: 0xef8,
        fileNum: 0x3ca0,
        gameMode: 0x3ca8,
        magicCapacity: 0x3f2e,
        cycleSceneFlags: 0x3f68,
        cycleSceneStride: 0x14,
    },
    play: {
        stateMain: 0x04,
        stateFrames: 0x9c,
        sceneId: 0xa4,
        playerActorFirst: 0x1ccc, // actorCtx.actorLists[ACTORCAT_PLAYER].first
        npcActorFirst: 0x1ce4,
        enemyActorFirst: 0x1cf0,
        propActorFirst: 0x1cfc,
        itemActionActorFirst: 0x1d08,
        bossActorFirst: 0x1d20,
        actorFlagsChest: 0x1e68, // actorCtx.sceneFlags.chest
        actorFlagsCollect: 0x1e74, // actorCtx.sceneFlags.collectible
        csState: 0x1f2c, // csCtx.state
        pauseState: 0x16f1c, // pauseCtx.state
        pauseDebug: 0x16f1e, // pauseCtx.debugEditor
        curRoomNum: 0x186e0, // roomCtx.curRoom.num
    },
    actor: {
        id: 0x00,
        room: 0x03,
        params: 0x1c,
        worldPos: 0x24, // world.pos
        health: 0xb7, // colChkInfo.health
        shapeRotY: 0xbe, // shape.rot.y
        next: 0x12c,
        update: 0x138,
    },
} as const;

/* What Player_InBlockingCsMode (z_player_lib.c) reads, from the same probe: the game's own test
 * for "the player has no control". */
export const MM_N64_CONTROL = {
    player: { stateFlags1: 0xa6c, stateFlags3: 0xa74, csAction: 0x394 },
    play: { transitionTrigger: 0x18875, transitionMode: 0x18b4a, isOverrideInputOn: 0x1f08 },
    /* PLAYER_STATE1_DEAD | _200 | _20000000 | _1 */
    stateFlags1Blocking: 0x20000281,
    /* PLAYER_STATE3_FLYING_WITH_HOOKSHOT */
    stateFlags3Blocking: 0x80,
    transTriggerStart: 0x14,
    transModeOff: 0,
} as const;

/* The structs' sizes (the probe): the reads cover whole structs. */
export const MM_N64_SAVE_BYTES = 0x48e8;
export const MM_N64_PLAY_BYTES = 0x19258;
export const MM_N64_ACTOR_BYTES = 0x144;

/* ROM build ids (n64BuildId: header code + version) the offsets above were verified against. */
export const MM_N64_SUPPORTED_BUILDS: ReadonlyMap<string, { region: string }> = new Map([
    ['NZSE.0', { region: 'mm-n64-us' }],
]);
