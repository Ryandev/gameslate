import type { GamePhase, GameState, ObjectiveStatus, Position3D } from '@gameslate/sdk';
import { classifyPdChrs, type PdRawChr } from './actors.js';
import { PD_ALL_STAGE_FLAGS } from './data/stage-flags.js';
import { PD_DIFFICULTY_IDS, PD_STAGE_IDS, PD_WEAPON_IDS } from './ids.js';
import { shooterMeterCounters } from '../shared/catalogue.js';

/* What the memory source reads each tick, already split into plain fields (see source.ts). */
export interface PerfectDarkRawSnapshot {
    timestamp: number;
    frame: number;
    stageNum: number;
    difficulty: number;
    stageFlags: number;
    tickMode: number;
    inCutscene: number;
    pauseMode: number;
    health: number;
    armour: number;
    pos: { x: number; y: number; z: number } | null;
    thetaDeg: number;
    roomId: number | undefined;
    equippedWeaponNum: number;
    weaponNums: number[];
    objectiveStatuses: number[];
    chrs?: PdRawChr[];
}

/* g_StageNum values for the front-end menus. */
const MENU_STAGES = new Set([0x5a, 0x5b, 0x5d]);
/* g_Vars.tickmode values. */
const TICKMODE_NORMAL = 1;
const TICKMODE_CUTSCENE = 6;
const TICKMODE_AUTOWALK = 7;
/* Coordinates beyond these are garbage reads, not positions in a level. */
const MAX_ABS_XZ = 40000;
const MAX_ABS_Y = 20000;
const POSITIONED_PHASES = new Set<GamePhase>(['in_stage', 'paused', 'cutscene']);

function phaseFor(snap: PerfectDarkRawSnapshot): GamePhase {
    if (snap.stageNum <= 0) return 'title';
    if (MENU_STAGES.has(snap.stageNum)) return 'menu';
    if (snap.pauseMode !== 0) return 'paused';
    if (snap.inCutscene !== 0 || snap.tickMode === TICKMODE_CUTSCENE) return 'cutscene';
    if (snap.tickMode !== TICKMODE_NORMAL && snap.tickMode !== TICKMODE_AUTOWALK) return 'loading';
    return 'in_stage';
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

function isPlausiblePosition(pos: { x: number; y: number; z: number }, thetaDeg: number): boolean {
    return (
        [pos.x, pos.y, pos.z, thetaDeg].every(Number.isFinite) &&
        Math.abs(pos.x) < MAX_ABS_XZ &&
        Math.abs(pos.y) < MAX_ABS_Y &&
        Math.abs(pos.z) < MAX_ABS_XZ
    );
}

function positionFor(snap: PerfectDarkRawSnapshot, phase: GamePhase): Position3D | null {
    const pos = snap.pos;
    if (!pos || !POSITIONED_PHASES.has(phase) || !isPlausiblePosition(pos, snap.thetaDeg)) {
        return null;
    }
    return {
        x: round1(pos.x),
        y: round1(pos.y),
        z: round1(pos.z),
        headingDeg: round1(((snap.thetaDeg % 360) + 360) % 360),
        roomId: snap.roomId !== undefined && snap.roomId >= 0 ? snap.roomId : undefined,
    };
}

function inventoryFor(snap: PerfectDarkRawSnapshot, equipped: string | null): string[] {
    const items = new Set<string>();
    for (const wnum of snap.weaponNums) {
        const id = PD_WEAPON_IDS[wnum];
        if (id) items.add(id);
    }
    if (equipped) items.add(equipped);
    return Array.from(items);
}

function objectiveStatus(code: number | undefined): ObjectiveStatus {
    if (code === 1) return 'complete';
    if (code === 2) return 'failed';
    return 'incomplete';
}

function objectivesFor(snap: PerfectDarkRawSnapshot): Record<string, ObjectiveStatus> {
    const objectives: Record<string, ObjectiveStatus> = {};
    snap.objectiveStatuses.forEach((code, i) => {
        objectives[`obj_${i}`] = objectiveStatus(code);
    });
    return objectives;
}

function stageFlagsFor(locationId: string, stageFlags: number): Record<string, boolean> {
    const flags: Record<string, boolean> = {};
    for (const [flagName, mask] of Object.entries(PD_ALL_STAGE_FLAGS[locationId] ?? {})) {
        flags[flagName] = (stageFlags & mask) !== 0;
    }
    return flags;
}

const clampUnit = (v: number): number => Math.max(0, Math.min(1, Math.round(v * 100) / 100));

/** Pure deterministic decoder (used both at runtime and in sanitized fixture tests). */
export function decodePerfectDarkSnapshot(snap: PerfectDarkRawSnapshot): GameState {
    const locationId = PD_STAGE_IDS[snap.stageNum] ?? `stage_0x${snap.stageNum.toString(16)}`;
    const phase = phaseFor(snap);
    const equipped = PD_WEAPON_IDS[snap.equippedWeaponNum] ?? null;
    const stats = { health: clampUnit(snap.health), shield: clampUnit(snap.armour) };
    const actors =
        snap.chrs !== undefined && POSITIONED_PHASES.has(phase)
            ? classifyPdChrs(snap.chrs)
            : undefined;
    return {
        phase,
        provenance: { source: 'ram', asOf: snap.timestamp, frame: snap.frame },
        locationId,
        difficulty: PD_DIFFICULTY_IDS[snap.difficulty] ?? 'agent',
        position: positionFor(snap, phase),
        ...(actors ? { enemies: actors.enemies, npcs: actors.npcs } : {}),
        stats,
        counters: shooterMeterCounters(stats),
        inventory: inventoryFor(snap, equipped),
        equipped,
        objectives: objectivesFor(snap),
        flags: stageFlagsFor(locationId, snap.stageFlags),
    };
}
