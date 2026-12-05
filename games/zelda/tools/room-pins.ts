import { num, pyRound } from '../../shared/tools/py.js';
import type { PyFloat, PyNum } from '../../shared/tools/py.js';
import {
    MM_CHEST_GI_LABELS,
    MM_ENEMY_ACTOR_LABELS,
    MM_NPC_ACTOR_LABELS,
    OOT_CHEST_GI_LABELS,
    OOT_ENEMY_ACTOR_LABELS,
    OOT_NPC_ACTOR_LABELS,
} from './data/actor-labels.js';
import { pyHypot } from '../../shared/tools/py-math.js';
import type { Bank, SceneActors } from './inputs.js';

/* Map pins for the chests, Gold Skulltulas, enemies and NPCs spawned in a layer's rooms. */

export type PinKind = 'poi' | 'objective' | 'enemy' | 'npc' | 'entry';

export interface ChestLabel {
    label: string;
    kind: PinKind;
}

interface ActorPin extends ChestLabel {
    spoilerFree: boolean;
    chestFlag?: number;
    gsFlag?: { index: number; mask: number };
}

export interface RoomPin {
    id: string;
    label: string;
    world: [PyFloat, PyFloat, PyFloat];
    kind: PinKind;
    spoilerFree: boolean;
    chestFlag?: number;
    gsFlag?: { index: number; mask: number };
}

const OOT_EN_BOX = 0x000a;
const OOT_EN_SW = 0x0095;
const OOT_EN_FIREFLY = 0x0013;
const OOT_EN_ZF = 0x0025;
const OOT_EN_RD = 0x0090;
const OOT_EN_WF = 0x01af;
const OOT_EN_AM = 0x0054;
const MM_OBJ_WARPSTONE = 0x0223;
const MM_EN_BOX = 0x0006;
const MM_EN_ELFORG = 0x01b0;
const MM_EN_FIREFLY = 0x000c;

const PIN_MARGIN = 22;
const CREATURE_DEDUP_DIST = 24.0;
const OBJECT_DEDUP_DIST = 16.0;

const enemy = (label: string): ActorPin => ({ label, kind: 'enemy', spoilerFree: false });
const npc = (label: string): ActorPin => ({ label, kind: 'npc', spoilerFree: true });

function keese(params: number): ActorPin {
    const t = params & 0x7;
    return enemy(t === 1 ? 'Fire Keese' : t === 4 ? 'Ice Keese' : 'Keese');
}

function chest(labels: ReadonlyMap<number, ChestLabel>, params: number): ActorPin | undefined {
    const found = labels.get((params >> 5) & 0x7f);
    return found && { ...found, spoilerFree: false, chestFlag: params & 0x1f };
}

function goldSkulltula(params: number): ActorPin {
    /*
     * Token flag (EnSw): gsFlags byte ((params & 0x1F00) >> 8) - 1, bit params & 0xFF.
     * Cross-checked vs SoH randomizer location_list: KF raw 0xAD02 -> area 0x0C bit 0x02
     * ("GS Know It All House"); Deku Tree raw 0x81xx -> area 0x00.
     */
    const area = ((params & 0x1f00) >> 8) - 1;
    const pin: ActorPin = { label: 'Gold Skulltula', kind: 'poi', spoilerFree: false };
    if (area >= 0 && params & 0xff) pin.gsFlag = { index: area, mask: params & 0xff };
    return pin;
}

function fromTables(
    aid: number,
    enemies: ReadonlyMap<number, string>,
    npcs: ReadonlyMap<number, string>,
): ActorPin | undefined {
    const e = enemies.get(aid);
    if (e !== undefined) return enemy(e);
    const n = npcs.get(aid);
    return n === undefined ? undefined : npc(n);
}

function classifyOotActor(aid: number, params: number): ActorPin | undefined {
    switch (aid) {
        case OOT_EN_BOX:
            return chest(OOT_CHEST_GI_LABELS, params);
        case OOT_EN_SW:
            return params & 0xe000 ? goldSkulltula(params) : enemy('Skullwalltula');
        case OOT_EN_FIREFLY:
            return keese(params);
        case OOT_EN_ZF:
            return enemy((params & 0xff) === 0xfe ? 'Dinolfos' : 'Lizalfos');
        case OOT_EN_RD:
            return enemy((params & 0xff) >= 0xfe ? 'Gibdo' : 'ReDead');
        case OOT_EN_WF:
            return enemy((params & 0xff) === 1 ? 'White Wolfos' : 'Wolfos');
        case OOT_EN_AM:
            /* params 0 is the movable statue; anything else is a hostile Armos. */
            return params !== 0 ? enemy('Armos') : undefined;
        default:
            return fromTables(aid, OOT_ENEMY_ACTOR_LABELS, OOT_NPC_ACTOR_LABELS);
    }
}

/* South Clock Town's two rupee chests share item ids with others, so they get their own names. */
const CLOCKTOWER_CHESTS = new Map<number, string>([
    [0x04, 'Red Rupee Chest (Straw Roof)'],
    [0x05, 'Purple Rupee Chest (Festival Tower)'],
]);

function classifyMmChest(sceneKey: string, params: number): ActorPin | undefined {
    const special =
        sceneKey === 'Z2_CLOCKTOWER' ? CLOCKTOWER_CHESTS.get((params >> 5) & 0x7f) : undefined;
    if (special === undefined) return chest(MM_CHEST_GI_LABELS, params);
    return { label: special, kind: 'poi', spoilerFree: false, chestFlag: params & 0x1f };
}

function classifyMmActor(sceneKey: string, aid: number, params: number): ActorPin | undefined {
    switch (aid) {
        case MM_OBJ_WARPSTONE:
            return { label: 'Owl Statue', kind: 'entry', spoilerFree: true };
        case MM_EN_BOX:
            return classifyMmChest(sceneKey, params);
        case MM_EN_ELFORG:
            return { label: 'Stray Fairy', kind: 'poi', spoilerFree: false };
        case MM_EN_FIREFLY:
            return keese(params);
        default:
            return fromTables(aid, MM_ENEMY_ACTOR_LABELS, MM_NPC_ACTOR_LABELS);
    }
}

export interface RoomPinsInput {
    bank: Bank;
    sceneKey: string;
    sceneActors: SceneActors | undefined;
    rooms: readonly number[];
    inBounds: (wx: number, wz: number, margin: number) => boolean;
}

interface PinCandidate {
    label: string;
    x: number;
    z: number;
    dist: number;
}

/** Same label within `dist` of a pin already placed (pins hold rounded positions). */
const isDuplicate = (pins: readonly RoomPin[], { label, x, z, dist }: PinCandidate): boolean =>
    pins.some(p => p.label === label && pyHypot(x - p.world[0].value, z - p.world[2].value) < dist);

const round1 = (v: PyNum): PyFloat => pyRound(num(v), 1);

export function extractRoomPins(input: RoomPinsInput): RoomPin[] {
    const { bank, sceneKey, sceneActors, rooms, inBounds } = input;
    const pins: RoomPin[] = [];
    if (!sceneActors) return pins;
    for (const r of rooms) {
        (sceneActors[String(r)] ?? []).forEach(([aid, ax, ay, az, params], idx) => {
            if (!inBounds(num(ax), num(az), PIN_MARGIN)) return;
            const actor =
                bank === 'oot'
                    ? classifyOotActor(aid, params)
                    : classifyMmActor(sceneKey, aid, params);
            if (!actor) return;
            const { label, kind, spoilerFree, chestFlag, gsFlag } = actor;
            const dist =
                kind === 'enemy' || kind === 'npc' ? CREATURE_DEDUP_DIST : OBJECT_DEDUP_DIST;
            if (isDuplicate(pins, { label, x: num(ax), z: num(az), dist })) return;
            const pin: RoomPin = {
                id: `act_r${r}_${idx}`,
                label,
                world: [round1(ax), round1(ay), round1(az)],
                kind,
                spoilerFree,
            };
            if (chestFlag !== undefined) pin.chestFlag = chestFlag;
            if (gsFlag !== undefined) pin.gsFlag = gsFlag;
            pins.push(pin);
        });
    }
    return pins;
}
