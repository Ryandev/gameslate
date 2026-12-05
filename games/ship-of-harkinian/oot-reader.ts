import type { Bytes } from '@gameslate/sdk';
import type { GameMemory, PluginSession } from '@gameslate/sdk/plugin';
import { seqlockSample } from '@gameslate/sdk/plugin';
import type { ActorLayout, Platform } from '../zelda/live.js';
import { fieldsOf, readEnemies, readNpcs, readPlayerActor, readPtrAt } from '../zelda/live.js';
import { getOotEnemyLabel, getOotNpcLabel } from './actors.js';
import type { SohRawSnapshot } from './decode.js';
import { decodeSohSnapshot } from './decode.js';

/*
 * Reading Ocarina of Time's save and PlayState into a snapshot. One reader for every build that
 * runs the decomp's structs (Ship of Harkinian on PC, the N64 cartridge in an emulator): a build
 * is its offsets, its platform (byte order, pointer size) and how far its structs reach.
 */

type Snapshot = Omit<SohRawSnapshot, 'timestamp' | 'frame'>;

type SaveField =
    | 'linkAge'
    | 'newf'
    | 'healthCapacity'
    | 'health'
    | 'magicLevel'
    | 'magic'
    | 'rupees'
    | 'bgsFlag'
    | 'savedSceneNum'
    | 'equipsButtonItems'
    | 'invItems'
    | 'invEquipment'
    | 'invUpgrades'
    | 'invQuestItems'
    | 'invDungeonItems'
    | 'invDungeonKeys'
    | 'invGsTokens'
    | 'gsFlags'
    | 'sceneFlags'
    | 'sceneFlagsStride'
    | 'sceneFlagsChest'
    | 'sceneFlagsCollect'
    | 'eventChkInf'
    | 'itemGetInf'
    | 'fileNum'
    | 'gameMode'
    | 'sceneSetupIndex'
    | 'magicCapacity';

type PlayField =
    | 'stateFrames'
    | 'sceneNum'
    | 'playerActorHead'
    | 'npcActorHead'
    | 'enemyActorHead'
    | 'propActorHead'
    | 'itemActionActorHead'
    | 'bossActorHead'
    | 'actorFlagsChest'
    | 'actorFlagsCollect'
    | 'csState'
    | 'pauseState'
    | 'curRoomNum';

/** Where a build keeps what Player_InBlockingCsMode reads (optional: without it, cutscenes are
 * guessed from csCtx and the scene setup, which calls a new game's first minutes a cutscene). */
export interface OotControl {
    player: { stateFlags1: number; stateFlags3: number; csAction: number };
    play: { transitionTrigger: number };
    stateFlags1Blocking: number;
    /* stateFlags3 is one byte in OoT */
    stateFlags3Blocking: number;
    transTriggerStart: number;
}

export interface OotBuild {
    save: Record<SaveField, number>;
    play: Record<PlayField, number>;
    actor: ActorLayout;
    /** gSaveContext is read in one block this long, covering every save field used */
    saveBytes: number;
    /** a PlayState must be mapped this far to cover the fields read from it */
    playBytes: number;
    control?: OotControl;
}

/** Where a running game keeps its state. */
export interface OotLocation {
    saveAt: bigint;
    /** the PlayState while gameplay runs, else null */
    playState(): bigint | null;
    /** the quest (0 vanilla, 1 Master Quest, 2 randomizer) */
    questId(): number;
}

const INV_ITEM_SLOTS = 24;
const EVENT_CHK_INF_WORDS = 14;
const GS_FLAG_WORDS = 6;
const ITEM_GET_INF_WORDS = 4;
/* Scenes with SavedSceneFlags entries, and those with dungeon item/key slots. */
const SAVED_SCENES = 101;
const DUNGEON_SCENES = 19;

type Fields = ReturnType<typeof fieldsOf>;

const words = (read: (at: number) => number, at: number, count: number, size: number) =>
    Array.from({ length: count }, (_, i) => read(at + i * size));

/** What only exists while a PlayState is loaded (scene, room, pause, Link, actors). */
interface LiveFields {
    sceneNum: number | undefined;
    roomId: number | undefined;
    pauseState: number;
    csState: number;
    inTransition?: boolean;
    playerInCutscene?: boolean;
    liveChestFlags: number;
    liveCollectFlags: number;
    pos: { x: number; y: number; z: number } | null;
    yawU16: number;
    enemies: Snapshot['enemies'];
    npcs: Snapshot['npcs'];
}

/* Outside gameplay: nothing live, so the save's own values stand. */
const NO_LIVE: LiveFields = {
    sceneNum: undefined,
    roomId: undefined,
    pauseState: 0,
    csState: 0,
    liveChestFlags: 0,
    liveCollectFlags: 0,
    pos: null,
    yawU16: 0,
    enemies: undefined,
    npcs: undefined,
};

/** A number in the game's memory, read in the build's byte order. */
function readAt(reader: GameMemory, address: bigint, bytes: number, p: Platform): Fields | null {
    const buf = reader.read(address, bytes);
    return buf ? fieldsOf(buf, p) : null;
}

/** PlayState's own fields: scene, room, pause/cutscene state and the live flag words. */
function readPlayScalars(reader: GameMemory, b: OotBuild, at: (off: number) => bigint) {
    const p = b.actor.platform;
    const room = reader.read(at(b.play.curRoomNum), 1)?.readInt8(0);
    return {
        sceneNum: readAt(reader, at(b.play.sceneNum), 2, p)?.s16(0),
        sceneRoom: room !== undefined && room >= 0 ? room : undefined,
        pauseState: readAt(reader, at(b.play.pauseState), 2, p)?.u16(0) ?? 0,
        csState: reader.read(at(b.play.csState), 1)?.readUInt8(0) ?? 0,
        liveChestFlags: readAt(reader, at(b.play.actorFlagsChest), 4, p)?.u32(0) ?? 0,
        liveCollectFlags: readAt(reader, at(b.play.actorFlagsCollect), 4, p)?.u32(0) ?? 0,
    };
}

/* Player_InBlockingCsMode, split: a screen transition, or the player without control (no player
 * at all counts: nobody to control). */
function readControl(reader: GameMemory, b: OotBuild, play: bigint, link: bigint) {
    const c = b.control;
    if (!c) return {};
    const u8 = (at: bigint) => reader.read(at, 1)?.readUInt8(0) ?? 0;
    const flags1 = reader.read(link + BigInt(c.player.stateFlags1), 4);
    const trigger = reader.read(play + BigInt(c.play.transitionTrigger), 1)?.readInt8(0);
    return {
        inTransition: trigger === c.transTriggerStart,
        playerInCutscene:
            !link ||
            ((flags1 ? fieldsOf(flags1, b.actor.platform).u32(0) : 0) & c.stateFlags1Blocking) !==
                0 ||
            (u8(link + BigInt(c.player.stateFlags3)) & c.stateFlags3Blocking) !== 0 ||
            u8(link + BigInt(c.player.csAction)) !== 0,
    };
}

function readPlay(reader: GameMemory, b: OotBuild, play: bigint): LiveFields {
    const at = (off: number): bigint => play + BigInt(off);
    const { sceneRoom, ...scalars } = readPlayScalars(reader, b, at);
    const playerPtr = readPtrAt(reader, at(b.play.playerActorHead), b.actor.platform);
    const link = readPlayerActor(reader, playerPtr, b.actor);
    const linkRoom = link && link.room >= 0 ? link.room : undefined;
    return {
        ...scalars,
        ...readControl(reader, b, play, playerPtr),
        /* The scene's room wins; Link's actor room covers rooms the scene hasn't set. */
        roomId: sceneRoom ?? linkRoom,
        pos: link ? link.pos : null,
        yawU16: link ? link.yawU16 : 0,
        enemies: readEnemies(
            reader,
            [at(b.play.enemyActorHead), at(b.play.bossActorHead)],
            b.actor,
            getOotEnemyLabel,
        ),
        npcs: readNpcs(
            reader,
            [at(b.play.npcActorHead), at(b.play.propActorHead), at(b.play.itemActionActorHead)],
            b.actor,
            getOotNpcLabel,
        ),
    };
}

/** Every scene's saved chest/collect words, with the live words of the current scene merged in. */
function sceneFlagWords(
    b: OotBuild,
    f: Fields,
    sceneNum: number,
    live: LiveFields,
): Pick<Snapshot, 'sceneChest' | 'sceneCollect' | 'chestFlags'> {
    const O = b.save;
    const base = (scene: number): number => O.sceneFlags + scene * O.sceneFlagsStride;
    const sceneChest = words(
        i => f.u32(i),
        base(0) + O.sceneFlagsChest,
        SAVED_SCENES,
        O.sceneFlagsStride,
    );
    const sceneCollect = words(
        i => f.u32(i),
        base(0) + O.sceneFlagsCollect,
        SAVED_SCENES,
        O.sceneFlagsStride,
    );
    const hasPlay = live !== NO_LIVE;
    const inSavedScene = sceneNum >= 0 && sceneNum < SAVED_SCENES;
    const savedChest = inSavedScene ? (sceneChest[sceneNum] ?? 0) : 0;
    const liveChest = live.liveChestFlags;
    if (hasPlay && inSavedScene) {
        sceneChest[sceneNum] = ((sceneChest[sceneNum] ?? 0) | liveChest) >>> 0;
        sceneCollect[sceneNum] = ((sceneCollect[sceneNum] ?? 0) | live.liveCollectFlags) >>> 0;
    }
    return { sceneChest, sceneCollect, chestFlags: (savedChest | liveChest) >>> 0 };
}

function dungeonFields(
    b: OotBuild,
    save: Bytes,
    sceneNum: number,
): Pick<Snapshot, 'dungeonItemsByte' | 'smallKeys'> {
    if (sceneNum < 0 || sceneNum >= DUNGEON_SCENES) return { dungeonItemsByte: 0, smallKeys: 0 };
    return {
        dungeonItemsByte: save.readUInt8(b.save.invDungeonItems + sceneNum),
        smallKeys: Math.max(0, save.readInt8(b.save.invDungeonKeys + sceneNum)),
    };
}

/* A file is loaded once newf reads "ZELDAZ", or (mid-load) when gameplay shows a sane save. */
function hasValidSave(b: OotBuild, save: Bytes, f: Fields, hasPlay: boolean): boolean {
    const newf = save.subarray(b.save.newf, b.save.newf + 6).toString('ascii');
    const fileNum = f.s32(b.save.fileNum);
    return (
        newf === 'ZELDAZ' ||
        (hasPlay &&
            f.s32(b.save.gameMode) === 0 &&
            fileNum >= 0 &&
            fileNum < 0xff &&
            f.s16(b.save.healthCapacity) > 0)
    );
}

/** Save fields that need no live state. */
function readSaveFields(b: OotBuild, save: Bytes, f: Fields) {
    const O = b.save;
    return {
        gameMode: f.s32(O.gameMode),
        linkAge: f.s32(O.linkAge),
        sceneSetupIndex: f.s32(O.sceneSetupIndex),
        health: f.s16(O.health),
        healthCapacity: f.s16(O.healthCapacity),
        magicLevel: save.readInt8(O.magicLevel),
        magic: save.readInt8(O.magic),
        magicCapacity: f.s16(O.magicCapacity),
        rupees: f.s16(O.rupees),
        gsTokens: f.s16(O.invGsTokens),
        equippedButton0: save.readUInt8(O.equipsButtonItems),
        invItems: words(i => save.readUInt8(i), O.invItems, INV_ITEM_SLOTS, 1),
        invEquipment: f.u16(O.invEquipment),
        bgsFlag: save.readUInt8(O.bgsFlag),
        gsFlags: words(f.u32, O.gsFlags, GS_FLAG_WORDS, 4),
        itemGetInf: words(f.u16, O.itemGetInf, ITEM_GET_INF_WORDS, 2),
        invUpgrades: f.u32(O.invUpgrades),
        questItems: f.u32(O.invQuestItems),
        eventChkInf: words(f.u16, O.eventChkInf, EVENT_CHK_INF_WORDS, 2),
    };
}

function readSnapshot(
    reader: GameMemory,
    b: OotBuild,
    loc: OotLocation,
    play: bigint | null,
): Snapshot | null {
    const save = reader.read(loc.saveAt, b.saveBytes);
    if (!save) return null;
    const f = fieldsOf(save, b.actor.platform);
    const hasPlay = play !== null;
    const live = hasPlay ? readPlay(reader, b, play) : NO_LIVE;
    const sceneNum = live.sceneNum ?? f.s16(b.save.savedSceneNum);
    return {
        ...readSaveFields(b, save, f),
        hasValidSave: hasValidSave(b, save, f, hasPlay),
        questId: loc.questId(),
        sceneNum,
        roomId: live.roomId,
        pauseState: live.pauseState,
        csState: live.csState,
        ...(live.inTransition !== undefined ? { inTransition: live.inTransition } : {}),
        ...(live.playerInCutscene !== undefined ? { playerInCutscene: live.playerInCutscene } : {}),
        ...sceneFlagWords(b, f, sceneNum, live),
        ...dungeonFields(b, save, sceneNum),
        pos: live.pos,
        yawU16: live.yawU16,
        enemies: live.enemies,
        npcs: live.npcs,
    };
}

export function createOotSession(reader: GameMemory, b: OotBuild, loc: OotLocation): PluginSession {
    /* Outside gameplay there is no PlayState frame counter: count polls instead. */
    let fallbackTick = 0;
    return {
        poll() {
            reader.refreshMappings();
            const play = loc.playState();
            /* One tick per poll, so the seqlock's before/after reads agree; incrementing per read
             * made them always differ and menus were never reported. */
            const pollTick = ++fallbackTick;
            const readFrame = (): number | null =>
                play === null
                    ? pollTick
                    : (readAt(reader, play + BigInt(b.play.stateFrames), 4, b.actor.platform)?.u32(
                          0,
                      ) ?? null);
            const sampled = seqlockSample(readFrame, () => readSnapshot(reader, b, loc, play));
            if (!sampled) return null;
            return decodeSohSnapshot({
                timestamp: Date.now(),
                frame: sampled.frame,
                ...sampled.value,
            });
        },
        /* nothing of its own to release: the core closes the game's memory */
        close: () => undefined,
    };
}
