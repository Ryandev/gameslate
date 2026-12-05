/* Objective and enemy pins of a stage, positioned from the pads its setup file places props on. */
import { num } from '../../shared/tools/py.js';
import type { Background } from './background.js';
import { BODY_LABELS } from './data/body-labels.js';
import type { Pad } from './input.js';
import { roundWorld, type Vec3 } from './landmarks.js';
import { pyRstrip } from '../../shared/tools/py-text.js';
import {
    chrKey,
    collectFlagTargets,
    mapTagsToPads,
    objKey,
    parseObjectiveBodies,
    type FlagTargets,
    type SetupDefs,
} from './setup-parse.js';

export interface Pin {
    id: string;
    label: string;
    world: Vec3;
    room: number | null;
    kind: string;
    requiresObjective?: string;
    spoilerFree: boolean;
}

export interface StageSetup {
    text: string;
    lines: string[];
    defs: SetupDefs;
}

interface PinContext {
    setup: StageSetup;
    pads: Map<string, Pad>;
    roomNames: Map<string, number>;
    bgi: Background;
    tagPads: Map<string, string>;
}

interface Spot {
    pos: Vec3;
    room: number | null;
}

const SAME_OBJECTIVE_SPOT = 80;
const SAME_ENEMY_SPOT = 160;
const MAX_ENEMIES = 24;
const MAX_PINS_PER_OBJECTIVE = 2;
const MAX_LABEL = 32;
const LABEL_CUT = 30;
const EXIT_RE = /^(escape|exit|evacuate|rendezvous|enter|gain entrance)/i;

function padSpot(ctx: PinContext, padId: string | undefined): Spot[] {
    const pad = padId === undefined ? undefined : ctx.pads.get(padId);
    return pad ? [{ pos: pad.pos, room: pad.room ?? null }] : [];
}

function tagSpot(ctx: PinContext, key: string | undefined): Spot[] {
    return key === undefined ? [] : padSpot(ctx, ctx.tagPads.get(key));
}

function objSpots(ctx: PinContext, names: string[]): Spot[] {
    return names.flatMap(name => {
        const tag = ctx.setup.defs.objs.get(name);
        return tagSpot(ctx, tag === undefined ? undefined : objKey(tag));
    });
}

function roomSpots(ctx: PinContext, names: string[]): Spot[] {
    return names.flatMap(name => {
        const rnum = ctx.roomNames.get(name);
        const o = rnum === undefined ? undefined : ctx.bgi.outlines.get(rnum);
        return o && rnum !== undefined ? [{ pos: [o.cx, o.medY, o.cz] as const, room: rnum }] : [];
    });
}

function namesIn(body: string, prefix: string): string[] {
    return [...body.matchAll(new RegExp(`\\b(${prefix}_[A-Z0-9_]+)\\b`, 'g'))].map(m => m[1] ?? '');
}

/* An objective that names no prop or room is located through the stage flags it completes:
 * the first props, else character, pad or room the AI list setting that flag mentions. */
function flagSpots(ctx: PinContext, body: string, flagTargets: Map<string, FlagTargets>): Spot[] {
    const spots: Spot[] = [];
    for (const [, flag = ''] of body.matchAll(/complete_flags\(\s*(STAGEFLAG_[A-Z0-9_]+)\s*\)/g)) {
        const ft = flagTargets.get(flag) ?? { objs: [], chrs: [], pads: [], rooms: [] };
        spots.push(...objSpots(ctx, ft.objs.slice(0, 2)));
        if (spots.length === 0) {
            spots.push(
                ...ft.chrs.slice(0, 1).flatMap(name => {
                    const chr = ctx.setup.defs.chrs.get(name);
                    return tagSpot(ctx, chr === undefined ? undefined : chrKey(chr));
                }),
            );
        }
        if (spots.length === 0) spots.push(...ft.pads.slice(0, 1).flatMap(id => padSpot(ctx, id)));
        if (spots.length === 0) spots.push(...roomSpots(ctx, ft.rooms.slice(0, 1)));
    }
    return spots;
}

function planarDistance(a: Vec3, b: Vec3): number {
    return Math.hypot(num(a[0]) - num(b[0]), num(a[2]) - num(b[2]));
}

function dedupeSpots(spots: Spot[]): Spot[] {
    const kept: Spot[] = [];
    for (const s of spots) {
        const far = kept.every(k => planarDistance(s.pos, k.pos) > SAME_OBJECTIVE_SPOT);
        if (far) kept.push(s);
    }
    return kept;
}

function shortLabel(label: string): string {
    const chars = [...label];
    return chars.length <= MAX_LABEL ? label : `${pyRstrip(chars.slice(0, LABEL_CUT).join(''))}…`;
}

function objectivePins(ctx: PinContext, objectiveLabels: Map<string, string>): Pin[] {
    const flagTargets = collectFlagTargets(ctx.setup.text, ctx.setup.defs, ctx.pads, ctx.roomNames);
    return parseObjectiveBodies(ctx.setup.text).flatMap(({ index, body }) => {
        const oid = `obj_${index}`;
        const label = objectiveLabels.get(oid) ?? oid;
        let spots = [
            ...objSpots(ctx, namesIn(body, 'OBJ')),
            ...roomSpots(ctx, namesIn(body, 'ROOM')),
        ];
        if (spots.length === 0) spots = flagSpots(ctx, body, flagTargets);
        return dedupeSpots(spots)
            .slice(0, MAX_PINS_PER_OBJECTIVE)
            .map((s, k) => ({
                id: k === 0 ? `pin_${oid}` : `pin_${oid}_${k + 1}`,
                label: shortLabel(label),
                world: roundWorld(s.pos),
                room: s.room,
                kind: EXIT_RE.test(label) ? 'exit' : 'objective',
                requiresObjective: oid,
                spoilerFree: false,
            }));
    });
}

const ENEMY_RE =
    /\bchr\([^,]+,\s*(0x[0-9a-fA-F]+|CHR_[A-Z0-9_]+|\d+)\s*,\s*(PAD_[A-Z0-9_]+)\s*,\s*(BODY_[A-Z0-9_]+)/;
const FRIENDLY_MARKERS = ['SPAWNFLAG_DONTSHOOTME', 'TEAM_ALLY', 'TEAM_NONCOMBAT'];

function enemyLabel(body: string): string | undefined {
    const known = BODY_LABELS[body];
    if (known) return known;
    if (body.includes('GUARD') || body.includes('TROOPER') || body.includes('SEC')) return 'Guard';
    return body.includes('SKEDAR') ? 'Skedar' : undefined;
}

/** Hostile `chr(...)` placements, at most one per 160 units and 24 per stage. */
function enemyPins(ctx: PinContext, pins: Pin[]): Pin[] {
    const enemies: Pin[] = [];
    for (const ln of ctx.setup.lines) {
        if (FRIENDLY_MARKERS.some(m => ln.includes(m))) continue;
        const [, , padId = '', body = ''] = ENEMY_RE.exec(ln) ?? [];
        const pad = ctx.pads.get(padId);
        const label = enemyLabel(body);
        if (!pad || label === undefined) continue;
        const crowded = [...pins, ...enemies].some(
            p => p.kind === 'enemy' && planarDistance(pad.pos, p.world) < SAME_ENEMY_SPOT,
        );
        if (crowded) continue;
        if (enemies.length + 1 > MAX_ENEMIES) break;
        enemies.push({
            id: `enemy_${enemies.length + 1}`,
            label,
            world: roundWorld(pad.pos),
            room: pad.room ?? null,
            kind: 'enemy',
            spoilerFree: false,
        });
    }
    return enemies;
}

export function extractStagePins(
    setup: StageSetup,
    bgi: Background,
    rooms: { names: Map<string, number>; pads: Map<string, Pad> },
    objectiveLabels: Map<string, string>,
): Pin[] {
    const tagPads = mapTagsToPads(setup.lines, setup.defs, rooms.pads);
    const ctx: PinContext = { setup, pads: rooms.pads, roomNames: rooms.names, bgi, tagPads };
    const pins = objectivePins(ctx, objectiveLabels);
    return [...pins, ...enemyPins(ctx, pins)];
}
