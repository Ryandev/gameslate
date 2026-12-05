import type {
    EnemyActor,
    GamePhase,
    GameState,
    NpcActor,
    ObjectiveProgress,
    ObjectiveStatus,
    Position3D,
} from '@gameslate/sdk';
import { MENU_LEVEL_IDS, TS2_DIFFICULTY_IDS, TS2_ITEM_IDS, TS2_LEVEL_IDS } from './ids.js';
import { shooterMeterCounters } from '../shared/catalogue.js';

/* What the memory source reads each tick, already split into plain fields (see source.ts). */
export interface TimeSplitters2RawSnapshot {
    timestamp: number;
    frame: number;
    levelId: number;
    gameMode: number;
    difficulty: number;
    pauseState: number;
    hasLocalPlayer: boolean;
    playerState: number;
    pos: { x: number; y: number; z: number } | null;
    yawDeg: number;
    roomId: number | undefined;
    health: number;
    maxHealth: number;
    armor: number;
    maxArmor: number;
    rightWeaponId: number;
    leftWeaponId: number;
    carriedItemIds: number[];
    objectiveStatuses: number[];
    objectiveProgress?: Record<string, ObjectiveProgress>;
    enemies?: EnemyActor[];
    npcs?: NpcActor[];
}

/* Level ids for the loader and the two cutscene players. */
const LEVEL_LOADING = 103;
const CUTSCENE_LEVELS = new Set([104, 106]);
/* Game modes */
const MODE_FRONTEND = 0;
const MODE_ARCADE = new Set([1, 2]);
export const MODE_STORY = 4;
const MODE_CHALLENGE = 8;
/* Player states that play a scripted sequence. */
const SCRIPTED_PLAYER_STATES = new Set([6, 8]);
/* objective.status values (offsets.ts). */
const OBJECTIVE_FAILED = 4;
const OBJECTIVE_COMPLETE = 5;
/* Counted objectives never have more than this many parts; larger targets are bad reads. */
export const MAX_PROGRESS_TARGET = 64;
const MAX_ABS_COORD = 100000;
const MIN_ARMOR = 0.01;
const POSITIONED_PHASES = new Set<GamePhase>(['in_stage', 'paused', 'cutscene']);
const ACTOR_PHASES = new Set<GamePhase>(['in_stage', 'paused']);

/* The Time Crystal objective of each Story level. */
const CRYSTAL_OBJECTIVE_BY_LEVEL: ReadonlyMap<number, string> = new Map([
    [35, 'obj_8'],
    [20, 'obj_8'],
    [34, 'obj_4'],
    [40, 'obj_3'],
    [38, 'obj_7'],
    [32, 'obj_5'],
    [31, 'obj_2'],
    [48, 'obj_1'],
    [41, 'obj_4'],
    [39, 'obj_3'],
]);

function isMenu(snap: TimeSplitters2RawSnapshot): boolean {
    return (
        snap.gameMode === MODE_FRONTEND ||
        MENU_LEVEL_IDS.has(snap.levelId) ||
        snap.levelId < 0 ||
        !snap.hasLocalPlayer
    );
}

function phaseFor(snap: TimeSplitters2RawSnapshot): GamePhase {
    if (snap.levelId === LEVEL_LOADING) return 'loading';
    if (CUTSCENE_LEVELS.has(snap.levelId)) return 'cutscene';
    if (isMenu(snap)) return 'menu';
    if (snap.pauseState !== 0) return 'paused';
    if (SCRIPTED_PLAYER_STATES.has(snap.playerState)) return 'cutscene';
    return 'in_stage';
}

const round = (v: number, places: number): number => Math.round(v * 10 ** places) / 10 ** places;

function positionFor(snap: TimeSplitters2RawSnapshot, phase: GamePhase): Position3D | null {
    const pos = snap.pos;
    if (!pos || !POSITIONED_PHASES.has(phase)) return null;
    const coords = [pos.x, pos.y, pos.z];
    if (
        !Number.isFinite(snap.yawDeg) ||
        !coords.every(v => Number.isFinite(v) && Math.abs(v) < MAX_ABS_COORD)
    ) {
        return null;
    }
    return {
        x: round(pos.x, 2),
        y: round(pos.y, 2),
        z: round(pos.z, 2),
        headingDeg: round(((snap.yawDeg % 360) + 360) % 360, 1),
        roomId: snap.roomId !== undefined && snap.roomId >= 1 ? snap.roomId : undefined,
    };
}

function inventoryFor(snap: TimeSplitters2RawSnapshot, equipped: string | null): string[] {
    const items = new Set<string>();
    if (equipped) items.add(equipped);
    const left = TS2_ITEM_IDS[snap.leftWeaponId];
    if (left) items.add(left);
    for (const id of snap.carriedItemIds) {
        const mapped = TS2_ITEM_IDS[id];
        if (mapped) items.add(mapped);
    }
    /* "Unarmed" is only worth listing when it's all the player has, or what they're holding. */
    if (items.size > 1 && equipped !== 'unarmed') items.delete('unarmed');
    return Array.from(items);
}

function objectiveStatus(raw: number): ObjectiveStatus {
    if (raw === OBJECTIVE_COMPLETE) return 'complete';
    if (raw === OBJECTIVE_FAILED) return 'failed';
    return 'incomplete';
}

/* Clamps counted progress to its target; a completed objective shows as full. */
function normalizedProgress(
    progress: Record<string, ObjectiveProgress> | undefined,
    objectives: Record<string, ObjectiveStatus>,
): Record<string, ObjectiveProgress> | undefined {
    const valid = Object.entries(progress ?? {}).filter(
        ([, p]) => p.target > 0 && p.target <= MAX_PROGRESS_TARGET,
    );
    if (valid.length === 0) return undefined;
    return Object.fromEntries(
        valid.map(([id, p]) => [
            id,
            {
                current:
                    objectives[id] === 'complete'
                        ? p.target
                        : Math.max(0, Math.min(p.target, Math.floor(p.current))),
                target: Math.floor(p.target),
            },
        ]),
    );
}

function flagsFor(
    snap: TimeSplitters2RawSnapshot,
    objectives: Record<string, ObjectiveStatus>,
): Record<string, boolean> {
    const crystal = CRYSTAL_OBJECTIVE_BY_LEVEL.get(snap.levelId);
    return {
        story_mode: snap.gameMode === MODE_STORY,
        arcade_mode: MODE_ARCADE.has(snap.gameMode),
        challenge_mode: snap.gameMode === MODE_CHALLENGE,
        has_armor: snap.armor > MIN_ARMOR,
        has_time_crystal: crystal !== undefined && objectives[crystal] === 'complete',
    };
}

const clampUnit = (v: number): number => Math.max(0, Math.min(1, round(v, 2)));

function statsFor(
    snap: TimeSplitters2RawSnapshot,
    phase: GamePhase,
): { health: number; shield: number } {
    const menuHealth = phase === 'menu' ? 1 : 0;
    return {
        health: snap.maxHealth > 0 ? clampUnit(snap.health / snap.maxHealth) : menuHealth,
        shield: snap.maxArmor > 0 ? clampUnit(snap.armor / snap.maxArmor) : 0,
    };
}

/* Actors only show while playing; other phases send an empty list rather than stale ones. */
function actorsFor(
    snap: TimeSplitters2RawSnapshot,
    phase: GamePhase,
): Pick<GameState, 'enemies' | 'npcs'> {
    const live = ACTOR_PHASES.has(phase);
    return {
        ...(snap.enemies !== undefined ? { enemies: live ? snap.enemies : [] } : {}),
        ...(snap.npcs !== undefined ? { npcs: live ? snap.npcs : [] } : {}),
    };
}

export function decodeTimeSplitters2Snapshot(snap: TimeSplitters2RawSnapshot): GameState {
    const phase = phaseFor(snap);
    const equipped = TS2_ITEM_IDS[snap.rightWeaponId] ?? TS2_ITEM_IDS[snap.leftWeaponId] ?? null;
    const objectives = Object.fromEntries(
        snap.objectiveStatuses.map((raw, i) => [`obj_${i}`, objectiveStatus(raw)]),
    );
    const progress = normalizedProgress(snap.objectiveProgress, objectives);
    const stats = statsFor(snap, phase);
    return {
        phase,
        provenance: { source: 'ram', asOf: snap.timestamp, frame: snap.frame },
        locationId:
            phase === 'menu'
                ? 'main_menu'
                : (TS2_LEVEL_IDS[snap.levelId] ?? `level_${snap.levelId}`),
        difficulty: TS2_DIFFICULTY_IDS[snap.difficulty] ?? 'normal',
        variant: 'vanilla',
        position: positionFor(snap, phase),
        stats,
        counters: shooterMeterCounters(stats),
        inventory: inventoryFor(snap, equipped),
        equipped,
        objectives,
        ...(progress ? { objectiveProgress: progress } : {}),
        flags: flagsFor(snap, objectives),
        ...actorsFor(snap, phase),
    };
}
