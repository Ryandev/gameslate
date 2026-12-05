/**
 * Ocarina of Time on the N64, US 1.2 (ROM header CZLE, version 2). Struct offsets come from
 * `tools/probe-oot-n64.c` compiled against the zeldaret/oot decompilation (commit 2c78bc7) for
 * the MIPS o32 ABI, with `sizeof(SaveContext) == 0x1428` and `sizeof(PlayState) == 0x12518`.
 * That checkout's `make VERSION=ntsc-1.2 REGION=US compress` is byte-identical to the US 1.2 ROM
 * (md5 57a9719ad547c516342e1a15d5c28c3d), so its symbol map gives the addresses below.
 * Memory-offsets rule: .claude/rules/memory-offsets.md.
 */
export const OOT_N64_SYMBOLS = {
    gSaveContext: 0x8011ac80n,
    /* z_camera.c: Camera_Init sets it to the PlayState it starts in; never cleared */
    cameraPlayState: 0x801194c8n,
    /* GameState.main while gameplay runs: how a stale cameraPlayState is told apart */
    Play_Main: 0x8009d1b8,
} as const;

/* Named as in SoH's table (offsets.ts) so one reader serves both; decomp names noted where they differ. */
export const OOT_N64_OFFSETS = {
    save: {
        linkAge: 0x04,
        newf: 0x1c,
        healthCapacity: 0x2e,
        health: 0x30,
        magicLevel: 0x32,
        magic: 0x33,
        rupees: 0x34,
        bgsFlag: 0x3e,
        savedSceneNum: 0x66, // savedSceneId
        equipsButtonItems: 0x68, // equips.buttonItems
        invItems: 0x74,
        invEquipment: 0x9c,
        invUpgrades: 0xa0,
        invQuestItems: 0xa4,
        invDungeonItems: 0xa8,
        invDungeonKeys: 0xbc,
        invGsTokens: 0xd0,
        sceneFlags: 0xd4,
        sceneFlagsStride: 0x1c,
        sceneFlagsChest: 0x0,
        sceneFlagsCollect: 0xc,
        gsFlags: 0xe9c,
        eventChkInf: 0xed4,
        itemGetInf: 0xef0,
        fileNum: 0x1354,
        gameMode: 0x135c,
        sceneSetupIndex: 0x1360, // sceneLayer
        magicCapacity: 0x13f4,
    },
    play: {
        stateMain: 0x04,
        stateFrames: 0x9c,
        sceneNum: 0xa4, // sceneId
        playerActorHead: 0x1c44, // actorCtx.actorLists[ACTORCAT_PLAYER].head
        npcActorHead: 0x1c54,
        enemyActorHead: 0x1c5c,
        propActorHead: 0x1c64,
        itemActionActorHead: 0x1c6c,
        bossActorHead: 0x1c7c,
        actorFlagsChest: 0x1d38, // actorCtx.flags.chest
        actorFlagsCollect: 0x1d44, // actorCtx.flags.collect
        csState: 0x1d6c, // csCtx.state
        pauseState: 0x10934, // pauseCtx.state
        curRoomNum: 0x11cbc, // roomCtx.curRoom.num
    },
    actor: {
        id: 0x00,
        room: 0x03,
        params: 0x1c,
        worldPos: 0x24, // world.pos
        shapeRotY: 0xb6, // shape.rot.y
        next: 0x124,
        update: 0x130,
    },
} as const;

/* What Player_InBlockingCsMode (z_player_lib.c) reads, from the same probe. */
export const OOT_N64_CONTROL = {
    player: { stateFlags1: 0x66c, stateFlags3: 0x682, csAction: 0x434 },
    play: { transitionTrigger: 0x11e15 },
    /* PLAYER_STATE1_DEAD | _29 | _0 */
    stateFlags1Blocking: 0x20000081,
    /* PLAYER_STATE3_FLYING_WITH_HOOKSHOT */
    stateFlags3Blocking: 0x80,
    transTriggerStart: 0x14,
} as const;

/* SaveContext and PlayState sizes (the probe): the reads cover whole structs. */
export const OOT_N64_SAVE_BYTES = 0x1428;
export const OOT_N64_PLAY_BYTES = 0x12518;
export const OOT_N64_ACTOR_BYTES = 0x13c;

/* ROM build ids (n64BuildId: header code + version) the offsets above were verified against. */
export const OOT_N64_SUPPORTED_BUILDS: ReadonlyMap<string, { region: string }> = new Map([
    ['CZLE.2', { region: 'oot-n64-us-1.2' }],
]);
