import {
    createEvaluationContext,
    evaluate,
    selectMapLayer,
    worldToMapPoint,
    type ConditionResult,
    type EvaluationContext,
    type GameManifest,
    type GameState,
    type MapLayer,
    type PackData,
    type Position3D,
    type RoomThing,
    type RoomThingKind,
} from '@mabelguide/sdk';
import createDebug from 'debug';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { promptJson } from './prompt-data.js';
import { playerWorld } from '../map/room-units.js';
import { PROMPT_LIMITS, PROMPT_TEXT_MAX } from './prompt-limits.js';

/*
 * The prompt's ROOM section (CHAT-21, CHAT-22): the things to use in the room the player stands in.
 * Their words are the catalogue's; what is where, the built map's; the state, distance and direction
 * Mabel's own words.
 */

const debug = createDebug('mabel:prompt');

const MAX_THINGS = 16;
/* what the section's keys and its "not shown" line may take of the limit */
const NOT_SHOWN_ROOM = 220;
/* nearer than this the player stands on it: a big switch is a few metres across */
const HERE_M = 3;
/* a height difference under this is about a step */
const NOTABLE_RISE_M = 1.5;

export interface PromptThing {
    thing: string;
    /** none for a door only something else can bar */
    state?: string;
    where: string;
    workedBy?: string;
    does?: string;
    changes?: string[];
    /** whether something stands in this way on, by name where it may be named, and what moves it */
    barred?: string;
    note?: string;
}
export interface RoomSection {
    things: PromptThing[];
    notShown?: string;
}

export interface RoomInput {
    manifest: GameManifest;
    state: GameState;
    pack?: PackData | undefined;
    spoilers: SpoilerScope;
    maxTier: 1 | 2 | 3;
}

/* what one thing may say of the others in the room */
interface Here {
    names: ReadonlyMap<string, string>;
    isUsed: (id: string) => ConditionResult;
    howWorked: (id: string) => string | undefined;
    mayName: (text: string | undefined) => boolean;
}

interface Placed {
    thing: RoomThing;
    kind: RoomThingKind;
}

/* a room the floor doesn't place: where it is from the player can't be told in metres */
const IN_YOUR_ROOM = 'in your room';

const SIDES = ['ahead', 'to the right', 'behind', 'to the left'] as const;

/* Which side of the way the player faces, read off the floor's own drawing, which shows both the
 * place and the player's arrow. A painted floor's picture has perspective, so it says nothing. */
function sideOf(layer: MapLayer | undefined, player: Position3D, target: RoomThing['world']) {
    if (!layer || layer.camera) return undefined;
    const me = worldToMapPoint(layer, player);
    const it = worldToMapPoint(layer, { ...player, x: target[0], z: target[2] });
    const bearing = (Math.atan2(it.u - me.u, me.v - it.v) * 180) / Math.PI;
    const turn = (((bearing - me.screenHeadingDeg) % 360) + 360) % 360;
    return SIDES[Math.round(turn / 90) % 4];
}

/** Where a thing is from the player: whole metres and fixed words only (CHAT-21); no height for one
 * that rises and sinks. */
export function whereFrom(
    player: Position3D,
    target: RoomThing['world'],
    {
        layer,
        unitsPerMeter,
        moves,
    }: { layer: MapLayer | undefined; unitsPerMeter: number; moves?: boolean | undefined },
): string {
    const metres = Math.hypot(target[0] - player.x, target[2] - player.z) / unitsPerMeter;
    const rise = (target[1] - player.y) / unitsPerMeter;
    const height =
        Math.abs(rise) < NOTABLE_RISE_M
            ? 'level'
            : `${Math.round(Math.abs(rise))} m ${rise > 0 ? 'higher' : 'lower'}`;
    if (metres < HERE_M)
        return moves || height === 'level' ? 'where you stand' : `where you stand, ${height}`;
    const side = sideOf(layer, player, target);
    return [
        `${Math.round(metres)} m away`,
        ...(side ? [side] : []),
        ...(moves ? [] : [height]),
    ].join(', ');
}

/* "by the Yellow block, until the Yellow pillar is worked (a pound on its top)": the names are the
 * pack's, and what is kept back isn't among them */
function barredBy({ thing }: Placed, here: Here, says: { movers: boolean; how: boolean }): string {
    const lines = (thing.barredBy ?? []).flatMap(b => {
        const by = here.names.get(b.thing);
        if (by === undefined || here.isUsed(b.thing) !== 'met') return [];
        const movers = (says.movers ? (b.until ?? []) : []).flatMap(id => {
            const name = here.names.get(id);
            const how = says.how ? here.howWorked(id) : undefined;
            return name === undefined ? [] : [`the ${name} is worked${how ? ` (${how})` : ''}`];
        });
        return [`by the ${by}${movers.length > 0 ? `, until ${movers.join(' or ')}` : ''}`];
    });
    return lines.join('; ');
}

const NOTHING_IN_IT = 'not barred by anything standing in it';

/* One text, always sent for a door something can stand in: over the limit it goes shorter, never
 * away (CHAT-24). What is kept back still bars, without its name (CHAT-22). */
function barredLine(placed: Placed, here: Here, mayTellHow: boolean): string | undefined {
    const bars = placed.thing.barredBy?.map(b => here.isUsed(b.thing));
    if (!bars) return undefined;
    if (!bars.includes('met')) return bars.includes('unknown') ? 'not read' : NOTHING_IN_IT;
    const tries = [
        ...(mayTellHow ? [{ movers: true, how: true }] : []),
        ...(mayTellHow ? [{ movers: true, how: false }] : []),
        { movers: false, how: false },
    ];
    const fits = (text: string) => promptJson(text).length <= PROMPT_TEXT_MAX;
    return (
        tries.map(says => barredBy(placed, here, says)).find(t => t !== '' && fits(t)) ?? 'barred'
    );
}

/* its own state; none for a door whose only one is whether something stands in it */
function stateWord({ thing, kind }: Placed, here: Here): string | undefined {
    if (!thing.usedWhen && !kind.states && thing.barredBy) return undefined;
    const used = here.isUsed(thing.id);
    if (used === 'unknown') return 'not read';
    const [word, plain] =
        used === 'met' ? [kind.states?.used, 'used'] : [kind.states?.unused, 'not used'];
    return word !== undefined && here.mayName(word) ? word : plain;
}

/* unknown is not "not there": left in, as Ref's `when` is */
const isGone = ({ when }: RoomThing, state: GameState, ctx: EvaluationContext) =>
    when !== undefined && evaluate(when, state, ctx) === 'unmet';

/* one room's things by id, over all the place's floors, those not there now among them */
function placedIn(p: RoomInput, room: number | undefined): Map<string, RoomThing> {
    const floors = p.manifest.locations[p.state.locationId]?.map?.layers ?? [];
    return new Map(
        floors.flatMap(f => f.things ?? []).flatMap(t => (t.room === room ? [[t.id, t]] : [])),
    );
}

/* those there now, with the kind the pack gives each */
function thingsIn(p: RoomInput, room: number, ctx: EvaluationContext): Placed[] {
    const kinds = new Map((p.pack?.catalogue.roomThings ?? []).map(k => [k.id, k]));
    return [...placedIn(p, room).values()].flatMap(thing => {
        const kind = kinds.get(thing.kind);
        if (!kind) {
            debug('room thing %s: the catalogue has no kind %s', thing.id, thing.kind);
            return [];
        }
        return isGone(thing, p.state, ctx) ? [] : [{ thing, kind }];
    });
}

/* CHAT-22: below "Everything" a reveal that doesn't hold, or a name that is unseen, keeps it back */
function isKeptBack({ thing, kind }: Placed, p: RoomInput, ctx: EvaluationContext): boolean {
    if (p.spoilers.level === 'all') return false;
    if (thing.revealWhen && evaluate(thing.revealWhen, p.state, ctx) !== 'met') return true;
    return p.spoilers.namesUnseen(kind.name);
}

/* two of one kind are told apart by a number, in the order of their ids: it stays a thing's own as
 * the player walks */
function numberedNames(shown: readonly Placed[]): Map<string, string> {
    const placed = [...shown].sort((a, b) =>
        a.thing.id.localeCompare(b.thing.id, 'en', { numeric: true }),
    );
    const total = new Map<string, number>();
    for (const { kind } of placed) total.set(kind.name, (total.get(kind.name) ?? 0) + 1);
    const nth = new Map<string, number>();
    return new Map(
        placed.map(({ thing, kind: { name } }) => {
            const n = (nth.get(name) ?? 0) + 1;
            nth.set(name, n);
            return [thing.id, (total.get(name) ?? 0) > 1 ? `${name} ${n}` : name];
        }),
    );
}

/** The kinds the player's room holds that the level lets be named, nearest first (CHAT-17). */
export function roomThingsHere(p: RoomInput): { shown: Placed[]; keptBack: number } {
    const { state, spoilers, pack } = p;
    const player = state.position;
    /* a place seen only before play is nobody's room (SPOILERS-30) */
    if (!pack || !player || player.roomId === undefined || spoilers.here !== state.locationId)
        return { shown: [], keptBack: 0 };
    const ctx = createEvaluationContext(pack.catalogue, state);
    /* MAP-624: nearness is in the world the things are in */
    const at = playerWorld(p.manifest.locations[state.locationId]?.map, player);
    const all = thingsIn(p, player.roomId, ctx);
    const away = ({ thing: { world } }: Placed) =>
        at ? Math.hypot(world[0] - at.x, world[1] - at.y, world[2] - at.z) : 0;
    const shown = all.filter(t => !isKeptBack(t, p, ctx)).sort((a, b) => away(a) - away(b));
    return { shown, keptBack: all.length - shown.length };
}

/* what a thing may say of itself and of the others in the player's room */
function hereOf(p: RoomInput, shown: readonly Placed[], ctx: EvaluationContext): Here {
    const { state, spoilers } = p;
    /* a bar kept back from the player still bars: it is asked for its state, never named */
    const all = placedIn(p, state.position?.roomId);
    const mayName = (text: string | undefined) => text !== undefined && !spoilers.namesUnseen(text);
    return {
        names: numberedNames(shown),
        mayName,
        isUsed: id => {
            const thing = all.get(id);
            if (!thing?.usedWhen) return 'unknown';
            return evaluate(
                thing.when ? { all: [thing.when, thing.usedWhen] } : thing.usedWhen,
                state,
                ctx,
            );
        },
        howWorked: id => {
            const how = shown.find(t => t.thing.id === id)?.kind.workedBy;
            return mayName(how) ? how : undefined;
        },
    };
}

/* A thing too long for the room left goes by its name, its state and what bars it. */
const inShort = ({ thing, state, where, barred }: PromptThing): PromptThing => ({
    thing,
    ...(state === undefined ? {} : { state }),
    where,
    ...(barred === undefined ? {} : { barred }),
});

/* The nearest first, whole while there is room, then in short. */
function fitThings(things: readonly PromptThing[]): PromptThing[] {
    const limit = PROMPT_LIMITS.room - NOT_SHOWN_ROOM;
    const kept: PromptThing[] = [];
    for (const thing of things) {
        const fits = (t: PromptThing) => promptJson([...kept, t]).length <= limit;
        const as = [thing, inShort(thing)].find(fits);
        if (as) kept.push(as);
    }
    return kept;
}

/** What is to be used in the player's room, or null with no room known or nothing in it. */
export function roomSection(p: RoomInput): RoomSection | null {
    const { state, pack, spoilers } = p;
    const { shown, keptBack } = roomThingsHere(p);
    const player = state.position;
    if (!pack || !player) return null;
    const ctx = createEvaluationContext(pack.catalogue, state);
    const map = p.manifest.locations[state.locationId]?.map;
    const floorId = map && selectMapLayer(map, player, null, 0).layerId;
    const layer = map?.layers.find(l => l.id === floorId);
    const { unitsPerMeter } = pack.world;
    const at = playerWorld(map, player);
    const here = hereOf(p, shown, ctx);
    const line = (key: 'workedBy' | 'does' | 'note', text: string | undefined) =>
        here.mayName(text) ? { [key]: text } : {};
    const things = shown.slice(0, MAX_THINGS).map((t): PromptThing => {
        const { thing, kind } = t;
        const changes = (thing.changes ?? []).flatMap(id => here.names.get(id) ?? []);
        const barred = barredLine(t, here, p.maxTier > 1);
        const state = stateWord(t, here);
        return {
            thing: here.names.get(thing.id) ?? kind.name,
            ...(state === undefined ? {} : { state }),
            where: at
                ? whereFrom(at, thing.world, { layer, unitsPerMeter, moves: kind.moves })
                : IN_YOUR_ROOM,
            ...(barred === undefined ? {} : { barred }),
            ...line('workedBy', kind.workedBy),
            /* the Subtle hint style is not handed the solution (CHAT-22) */
            ...(p.maxTier === 1
                ? {}
                : {
                      ...line('does', kind.does),
                      ...(changes.length > 0 ? { changes } : {}),
                      ...line('note', kind.note),
                  }),
        };
    });
    const kept = fitThings(things);
    const over = shown.length - kept.length;
    const notShown = [
        ...(over > 0 ? [`${over} more: over the size limit.`] : []),
        ...(keptBack > 0 && spoilers.level === 'left'
            ? [`${keptBack} kept back by the player's spoiler setting: don't guess what they are.`]
            : []),
    ].join(' ');
    if (kept.length === 0 && notShown === '') return null;
    return { things: kept, ...(notShown ? { notShown } : {}) };
}
