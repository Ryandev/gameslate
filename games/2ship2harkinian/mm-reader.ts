import type { Bytes } from '@gameslate/sdk';
import type { GameMemory, PluginSession } from '@gameslate/sdk/plugin';
import { seqlockSample } from '@gameslate/sdk/plugin';
import type { ActorLayout } from '../zelda/live.js';
import { fieldsOf, readEnemies, readNpcs, readPlayerActor, readPtrAt } from '../zelda/live.js';
import { getMmEnemyLabel, getMmNpcLabel } from './actors.js';
import type { TwoShipRawSnapshot } from './decode.js';
import { decodeTwoShipSnapshot } from './decode.js';
import { dungeonIndexForScene } from './ids.js';

/*
 * Reading Majora's Mask's save and PlayState into a snapshot. One reader for every build that
 * runs the decomp's structs (2 Ship 2 Harkinian on PC, the N64 cartridge in an emulator): a build
 * is its offsets, its platform (byte order, pointer size) and how far its structs reach.
 */

type Snapshot = Omit<TwoShipRawSnapshot, 'timestamp' | 'frame'>;

type SaveField =
    | 'equippedMask'
    | 'isFirstCycle'
    | 'time'
    | 'isNight'
    | 'day'
    | 'playerForm'
    | 'newf'
    | 'healthCapacity'
    | 'health'
    | 'magicLevel'
    | 'magic'
    | 'rupees'
    | 'owlActivationFlags'
    | 'savedSceneId'
    | 'equipsButtonItems'
    | 'equipsMask'
    | 'invItems'
    | 'invUpgrades'
    | 'invQuestItems'
    | 'invDungeonItems'
    | 'invDungeonKeys'
    | 'invStrayFairies'
    | 'permSceneFlags'
    | 'permSceneStride'
    | 'skullTokenCount'
    | 'weekEventReg'
    | 'fileNum'
    | 'gameMode'
    | 'magicCapacity'
    | 'cycleSceneFlags'
    | 'cycleSceneStride';

type PlayField =
    | 'stateFrames'
    | 'sceneId'
    | 'playerActorFirst'
    | 'npcActorFirst'
    | 'enemyActorFirst'
    | 'propActorFirst'
    | 'itemActionActorFirst'
    | 'bossActorFirst'
    | 'actorFlagsChest'
    | 'actorFlagsCollect'
    | 'csState'
    | 'pauseState'
    | 'pauseDebug'
    | 'curRoomNum';

/** Where a build keeps what Player_InBlockingCsMode reads (optional: a build without it decides
 * cutscenes by csCtx alone, which misses scripted scenes such as MM's opening). */
export interface MmControl {
    player: { stateFlags1: number; stateFlags3: number; csAction: number };
    play: { transitionTrigger: number; transitionMode: number; isOverrideInputOn: number };
    stateFlags1Blocking: number;
    stateFlags3Blocking: number;
    transTriggerStart: number;
    transModeOff: number;
}

export interface MmBuild {
    save: Record<SaveField, number>;
    play: Record<PlayField, number>;
    actor: ActorLayout;
    /** gSaveContext is read in two blocks: the save proper from its start, this long, ... */
    saveHeadBytes: number;
    /** ... and the tail from fileNum (game mode, magic capacity, cycle flags), this long */
    saveTailBytes: number;
    /** a PlayState must be mapped this far to cover the fields read from it */
    playBytes: number;
    control?: MmControl;
}

/** Where a running game keeps its state. */
export interface MmLocation {
    saveAt: bigint;
    /** the PlayState while gameplay runs, else null */
    playState(): bigint | null;
    /** the save's type (a port's randomizer saves), from the save's first block */
    saveType(head: Bytes): number;
}

const INV_ITEM_SLOTS = 48;
const WEEK_EVENT_BYTES = 32;
/* invStrayFairies[0..3] are the four temples'; [4] is Clock Town's fairy, counted outside them. */
const CLOCK_TOWN_FAIRY_SLOT = 4;
const FORM_HUMAN = 4;
/* Scenes with permanent/cycle scene flag entries. */
const FLAGGED_SCENES = 120;
/* Within a scene flag entry: chest word at +0, collect word at +16. */
const COLLECT_WORD = 16;
const SCENE_FLAG_ENTRY_BYTES = 20;

type Fields = ReturnType<typeof fieldsOf>;

/** What only exists while a PlayState is loaded (scene, room, pause, Link, actors). */
interface LiveFields {
    sceneId: number | undefined;
    roomId: number | undefined;
    pauseState: number;
    csState: number;
    inTransition?: boolean;
    playerInCutscene?: boolean;
    liveChestFlags: number;
    liveCollectFlags0: number;
    pos: { x: number; y: number; z: number } | null;
    yawU16: number;
    enemies: Snapshot['enemies'];
    npcs: Snapshot['npcs'];
}

/* Outside gameplay: nothing live, so the save's own values stand. */
const NO_LIVE: LiveFields = {
    sceneId: undefined,
    roomId: undefined,
    pauseState: 0,
    csState: 0,
    liveChestFlags: 0,
    liveCollectFlags0: 0,
    pos: null,
    yawU16: 0,
    enemies: undefined,
    npcs: undefined,
};

/** PlayState's own fields: scene, room, pause/cutscene state and the live flag words. */
function readPlayScalars(reader: GameMemory, b: MmBuild, at: (off: number) => bigint) {
    const p = b.actor.platform;
    const read = (off: number, n: number) => {
        const buf = reader.read(at(off), n);
        return buf ? fieldsOf(buf, p) : null;
    };
    const room = reader.read(at(b.play.curRoomNum), 1)?.readInt8(0);
    /* the pause state and the debug editor's: either set means the pause menu is up */
    const pause = read(b.play.pauseState, 2);
    const debug = read(b.play.pauseDebug, 2);
    return {
        sceneId: read(b.play.sceneId, 2)?.s16(0),
        sceneRoom: room !== undefined && room >= 0 ? room : undefined,
        pauseState: (pause?.u16(0) ?? 0) | (debug?.u16(0) ?? 0),
        csState: reader.read(at(b.play.csState), 1)?.readUInt8(0) ?? 0,
        liveChestFlags: read(b.play.actorFlagsChest, 4)?.u32(0) ?? 0,
        liveCollectFlags0: read(b.play.actorFlagsCollect, 4)?.u32(0) ?? 0,
    };
}

/* Player_InBlockingCsMode, split: a screen transition, or the player without control (no player
 * at all counts too). */
function readControl(reader: GameMemory, b: MmBuild, play: bigint, link: bigint) {
    const c = b.control;
    if (!c) return {};
    const p = b.actor.platform;
    /* an unreadable byte or word reads 0: no flag set, nothing running */
    const u8 = (at: bigint) => reader.read(at, 1)?.readUInt8(0) ?? 0;
    const u32 = (at: bigint) => {
        const buf = reader.read(at, 4);
        return buf ? fieldsOf(buf, p).u32(0) : 0;
    };
    const trigger = reader.read(play + BigInt(c.play.transitionTrigger), 1)?.readInt8(0);
    const inTransition =
        trigger === c.transTriggerStart ||
        u8(play + BigInt(c.play.transitionMode)) !== c.transModeOff;
    /* no player at all counts: nobody to control */
    if (!link) return { inTransition, playerInCutscene: true };
    return {
        inTransition,
        playerInCutscene:
            (u32(link + BigInt(c.player.stateFlags1)) & c.stateFlags1Blocking) !== 0 ||
            (u32(link + BigInt(c.player.stateFlags3)) & c.stateFlags3Blocking) !== 0 ||
            u8(link + BigInt(c.player.csAction)) !== 0 ||
            u8(play + BigInt(c.play.isOverrideInputOn)) !== 0,
    };
}

function readPlay(reader: GameMemory, b: MmBuild, play: bigint): LiveFields {
    const at = (off: number): bigint => play + BigInt(off);
    const { sceneRoom, ...scalars } = readPlayScalars(reader, b, at);
    const p = b.actor.platform;
    const linkAt = readPtrAt(reader, at(b.play.playerActorFirst), p);
    const link = readPlayerActor(reader, linkAt, b.actor);
    const linkRoom = link && link.room >= 0 ? link.room : undefined;
    return {
        ...scalars,
        ...readControl(reader, b, play, linkAt),
        /* The scene's room wins; Link's actor room covers rooms the scene hasn't set. */
        roomId: sceneRoom ?? linkRoom,
        pos: link ? link.pos : null,
        yawU16: link ? link.yawU16 : 0,
        enemies: readEnemies(
            reader,
            [at(b.play.enemyActorFirst), at(b.play.bossActorFirst)],
            b.actor,
            getMmEnemyLabel,
        ),
        npcs: readNpcs(
            reader,
            [at(b.play.npcActorFirst), at(b.play.propActorFirst), at(b.play.itemActionActorFirst)],
            b.actor,
            getMmNpcLabel,
        ),
    };
}

/** The save's two blocks, read with the build's byte order. */
interface Save {
    head: Bytes;
    h: Fields;
    t: Fields;
    tailLength: number;
    /** a tail field's offset within the tail block */
    inTail(field: number): number;
}

/** The current scene's chest and first collect word: permanent | this cycle | live. */
function sceneFlags(
    b: MmBuild,
    s: Save,
    sceneId: number,
    live: LiveFields,
): Pick<Snapshot, 'chestFlags' | 'collectFlags0'> {
    let chest = live.liveChestFlags;
    let collect = live.liveCollectFlags0;
    if (sceneId >= 0 && sceneId < FLAGGED_SCENES) {
        const perm = b.save.permSceneFlags + sceneId * b.save.permSceneStride;
        if (perm + SCENE_FLAG_ENTRY_BYTES <= s.head.length) {
            chest |= s.h.u32(perm);
            collect |= s.h.u32(perm + COLLECT_WORD);
        }
        const cycle = s.inTail(b.save.cycleSceneFlags) + sceneId * b.save.cycleSceneStride;
        if (cycle >= 0 && cycle + SCENE_FLAG_ENTRY_BYTES <= s.tailLength) {
            chest |= s.t.u32(cycle);
            collect |= s.t.u32(cycle + COLLECT_WORD);
        }
    }
    return { chestFlags: chest >>> 0, collectFlags0: collect >>> 0 };
}

function dungeonFields(
    b: MmBuild,
    head: Bytes,
    sceneId: number,
): Pick<Snapshot, 'dungeonItemsByte' | 'smallKeys' | 'strayFairies'> {
    const d = dungeonIndexForScene(sceneId);
    const fairies = (slot: number): number =>
        Math.max(0, head.readInt8(b.save.invStrayFairies + slot));
    if (d < 0)
        return { dungeonItemsByte: 0, smallKeys: 0, strayFairies: fairies(CLOCK_TOWN_FAIRY_SLOT) };
    return {
        dungeonItemsByte: head.readUInt8(b.save.invDungeonItems + d),
        smallKeys: Math.max(0, head.readInt8(b.save.invDungeonKeys + d)),
        strayFairies: fairies(d),
    };
}

/* A file is loaded once newf reads "ZELDA3", or (mid-load) when gameplay shows a sane save. */
function hasValidSave(b: MmBuild, s: Save, hasPlay: boolean): boolean {
    const newf = s.head.subarray(b.save.newf, b.save.newf + 6).toString('ascii');
    const fileNum = s.t.s32(0);
    return (
        newf === 'ZELDA3' ||
        (hasPlay &&
            s.t.s32(s.inTail(b.save.gameMode)) === 0 &&
            fileNum >= 0 &&
            fileNum < 0xff &&
            s.h.s16(b.save.healthCapacity) > 0)
    );
}

/* The B button item of the current form (human uses slot 0). */
function equippedButton(b: MmBuild, head: Bytes, playerForm: number): number {
    const formSlot = playerForm === FORM_HUMAN ? 0 : Math.min(3, playerForm);
    return head.readUInt8(b.save.equipsButtonItems + formSlot * 4);
}

function dungeonFairyCounts(b: MmBuild, head: Bytes): [number, number, number, number] {
    const f = (i: number): number => Math.max(0, head.readInt8(b.save.invStrayFairies + i));
    return [f(0), f(1), f(2), f(3)];
}

/** Save fields that need no live state. */
function readSaveFields(b: MmBuild, s: Save) {
    const { head, h, t } = s;
    const playerForm = head.readUInt8(b.save.playerForm);
    return {
        gameMode: t.s32(s.inTail(b.save.gameMode)),
        isFirstCycle: head.readUInt8(b.save.isFirstCycle),
        day: h.s32(b.save.day),
        isNight: h.s32(b.save.isNight),
        timeU16: h.u16(b.save.time),
        playerForm,
        equippedMask: head.readUInt8(b.save.equippedMask),
        health: h.s16(b.save.health),
        healthCapacity: h.s16(b.save.healthCapacity),
        magicLevel: head.readInt8(b.save.magicLevel),
        magic: head.readInt8(b.save.magic),
        magicCapacity: t.s16(s.inTail(b.save.magicCapacity)),
        rupees: h.s16(b.save.rupees),
        equipsMask: h.u16(b.save.equipsMask),
        equippedBtn0: equippedButton(b, head, playerForm),
        invItems: Array.from({ length: INV_ITEM_SLOTS }, (_, i) =>
            head.readUInt8(b.save.invItems + i),
        ),
        invUpgrades: h.u32(b.save.invUpgrades),
        owlActivationFlags: h.u16(b.save.owlActivationFlags),
        skullTokenCount: h.u32(b.save.skullTokenCount),
        dungeonFairies: dungeonFairyCounts(b, head),
        questItems: h.u32(b.save.invQuestItems),
        weekEventReg: Array.from({ length: WEEK_EVENT_BYTES }, (_, i) =>
            head.readUInt8(b.save.weekEventReg + i),
        ),
    };
}

function readSnapshot(
    reader: GameMemory,
    b: MmBuild,
    where: MmLocation,
    play: bigint | null,
): Snapshot | null {
    const head = reader.read(where.saveAt, b.saveHeadBytes);
    const tail = reader.read(where.saveAt + BigInt(b.save.fileNum), b.saveTailBytes);
    if (!head || !tail) return null;
    const p = b.actor.platform;
    const s: Save = {
        head,
        h: fieldsOf(head, p),
        t: fieldsOf(tail, p),
        tailLength: tail.length,
        inTail: field => field - b.save.fileNum,
    };
    const live = play !== null ? readPlay(reader, b, play) : NO_LIVE;
    const sceneId = live.sceneId ?? s.h.s16(b.save.savedSceneId);
    return {
        ...readSaveFields(b, s),
        saveType: where.saveType(head),
        hasValidSave: hasValidSave(b, s, play !== null),
        sceneId,
        roomId: live.roomId,
        pauseState: live.pauseState,
        csState: live.csState,
        ...(live.inTransition !== undefined ? { inTransition: live.inTransition } : {}),
        ...(live.playerInCutscene !== undefined ? { playerInCutscene: live.playerInCutscene } : {}),
        ...dungeonFields(b, head, sceneId),
        ...sceneFlags(b, s, sceneId, live),
        pos: live.pos,
        yawU16: live.yawU16,
        enemies: live.enemies,
        npcs: live.npcs,
    };
}

/** A session reading one running build of Majora's Mask. */
export function createMmSession(
    reader: GameMemory,
    build: MmBuild,
    where: MmLocation,
): PluginSession {
    /* Outside gameplay there is no PlayState frame counter: count polls instead. */
    let fallbackTick = 0;
    return {
        poll() {
            reader.refreshMappings();
            const play = where.playState();
            /* One tick per poll, so the seqlock's before/after reads agree; incrementing per read
             * made them always differ and menus were never reported. */
            const pollTick = ++fallbackTick;
            const readFrame = (): number | null => {
                if (play === null) return pollTick;
                const buf = reader.read(play + BigInt(build.play.stateFrames), 4);
                return buf ? fieldsOf(buf, build.actor.platform).u32(0) : null;
            };
            const sampled = seqlockSample(readFrame, () =>
                readSnapshot(reader, build, where, play),
            );
            if (!sampled) return null;
            return decodeTwoShipSnapshot({
                timestamp: Date.now(),
                frame: sampled.frame,
                ...sampled.value,
            });
        },
        /* nothing of its own to release: the core closes the game's memory */
        close: () => undefined,
    };
}
