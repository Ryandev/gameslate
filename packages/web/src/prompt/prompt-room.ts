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
} from '@gameslate/sdk';
import createDebug from 'debug';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { fitList, PROMPT_LIMITS } from './prompt-limits.js';

/*
 * The prompt's ROOM section (CHAT-21, CHAT-22): the things to use in the room the player stands in.
 * Their words are the catalogue's; what is where, the built map's; the state, distance and direction
 * GameSlate's own words.
 */

const debug = createDebug('gameslate:prompt');

const MAX_THINGS = 16;
/* what the section's keys and its "not shown" line may take of the limit */
const NOT_SHOWN_ROOM = 220;
/* nearer than this the player stands on it: a big switch is a few metres across */
const HERE_M = 3;
/* a height difference under this is about a step */
const NOTABLE_RISE_M = 1.5;

export interface PromptThing {
    thing: string;
    state: string;
    where: string;
    workedBy?: string;
    does?: string;
    changes?: string[];
    /** what stands in this way on, and what moves it */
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

interface Seen {
    state: GameState;
    ctx: EvaluationContext;
}

/* what one thing may say of the others in the room */
interface Here {
    names: ReadonlyMap<string, string>;
    isUsed: (id: string) => ConditionResult;
    howWorked: (id: string) => string | undefined;
}

interface Placed {
    thing: RoomThing;
    kind: RoomThingKind;
}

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

/** Where a thing is from the player: whole metres and fixed words only (CHAT-21). */
export function whereFrom(
    player: Position3D,
    target: RoomThing['world'],
    { layer, unitsPerMeter }: { layer: MapLayer | undefined; unitsPerMeter: number },
): string {
    const metres = Math.hypot(target[0] - player.x, target[2] - player.z) / unitsPerMeter;
    const rise = (target[1] - player.y) / unitsPerMeter;
    const height =
        Math.abs(rise) < NOTABLE_RISE_M
            ? 'level'
            : `${Math.round(Math.abs(rise))} m ${rise > 0 ? 'higher' : 'lower'}`;
    if (metres < HERE_M)
        return height === 'level' ? 'where you stand' : `where you stand, ${height}`;
    const side = sideOf(layer, player, target);
    return [`${Math.round(metres)} m away`, ...(side ? [side] : []), height].join(', ');
}

/* a way on with no state of its own is barred while anything that can stand in it does */
function barredWord({ thing }: Placed, here: Here): string {
    const bars = (thing.barredBy ?? []).map(b => here.isUsed(b.thing));
    if (bars.includes('met')) return 'barred';
    return bars.includes('unknown') ? 'not read' : 'not barred';
}

/* "by the Yellow block, until the Yellow pillar is worked (a pound on its top)": the names are the
 * pack's, and what is kept back isn't among them */
function barredLine({ thing }: Placed, here: Here, mayTellHow: boolean): string | undefined {
    const lines = (thing.barredBy ?? []).flatMap(b => {
        const by = here.names.get(b.thing);
        if (by === undefined || here.isUsed(b.thing) !== 'met') return [];
        const movers = (mayTellHow ? (b.until ?? []) : []).flatMap(id => {
            const name = here.names.get(id);
            const how = here.howWorked(id);
            return name === undefined ? [] : [`the ${name} is worked${how ? ` (${how})` : ''}`];
        });
        return [`by the ${by}${movers.length > 0 ? `, until ${movers.join(' or ')}` : ''}`];
    });
    return lines.length > 0 ? lines.join('; ') : undefined;
}

function stateWord(placed: Placed, here: Here, { state, ctx }: Seen): string {
    const { thing, kind } = placed;
    if (!thing.usedWhen && thing.barredBy) return barredWord(placed, here);
    const used = thing.usedWhen ? evaluate(thing.usedWhen, state, ctx) : 'unknown';
    if (used === 'unknown') return 'not read';
    return used === 'met' ? (kind.states?.used ?? 'used') : (kind.states?.unused ?? 'not used');
}

/* the things of one room over all the place's floors, each once, with the kind the pack gives it */
function thingsIn(p: RoomInput, room: number, ctx: EvaluationContext): Placed[] {
    const kinds = new Map((p.pack?.catalogue.roomThings ?? []).map(k => [k.id, k]));
    const floors = p.manifest.locations[p.state.locationId]?.map?.layers ?? [];
    const here = new Map(
        floors.flatMap(f => f.things ?? []).flatMap(t => (t.room === room ? [[t.id, t]] : [])),
    );
    return [...here.values()].flatMap(thing => {
        const kind = kinds.get(thing.kind);
        if (!kind) {
            debug('room thing %s: the catalogue has no kind %s', thing.id, thing.kind);
            return [];
        }
        /* unknown is not "not there": left in, as Ref's `when` is */
        if (thing.when && evaluate(thing.when, p.state, ctx) === 'unmet') return [];
        return [{ thing, kind }];
    });
}

/* CHAT-22: below "Everything" a reveal that doesn't hold, or a name that is unseen, keeps it back */
function isKeptBack({ thing, kind }: Placed, p: RoomInput, ctx: EvaluationContext): boolean {
    if (p.spoilers.level === 'all') return false;
    if (thing.revealWhen && evaluate(thing.revealWhen, p.state, ctx) !== 'met') return true;
    return p.spoilers.namesUnseen(kind.name);
}

/* two of one kind are told apart by a number, the nearest first */
function numberedNames(placed: readonly Placed[]): Map<string, string> {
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
    const all = thingsIn(p, player.roomId, ctx);
    const away = ({ thing: { world } }: Placed) =>
        Math.hypot(world[0] - player.x, world[1] - player.y, world[2] - player.z);
    const shown = all.filter(t => !isKeptBack(t, p, ctx)).sort((a, b) => away(a) - away(b));
    return { shown, keptBack: all.length - shown.length };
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
    const names = numberedNames(shown);
    /* a bar kept back from the player still bars: it is asked for its state, never named */
    const all = new Map((map?.layers ?? []).flatMap(l => l.things ?? []).map(t => [t.id, t]));
    const mayName = (text: string | undefined) => text !== undefined && !spoilers.namesUnseen(text);
    const here: Here = {
        names,
        isUsed: id => {
            const usedWhen = all.get(id)?.usedWhen;
            return usedWhen ? evaluate(usedWhen, state, ctx) : 'unknown';
        },
        howWorked: id => {
            const how = shown.find(t => t.thing.id === id)?.kind.workedBy;
            return mayName(how) ? how : undefined;
        },
    };
    const line = (key: 'workedBy' | 'does' | 'note', text: string | undefined) =>
        mayName(text) ? { [key]: text } : {};
    const things = shown.slice(0, MAX_THINGS).map((t): PromptThing => {
        const { thing, kind } = t;
        const changes = (thing.changes ?? []).flatMap(id => names.get(id) ?? []);
        const barred = barredLine(t, here, p.maxTier > 1);
        return {
            thing: names.get(thing.id) ?? kind.name,
            state: stateWord(t, here, { state, ctx }),
            where: whereFrom(player, thing.world, {
                layer,
                unitsPerMeter: pack.world.unitsPerMeter,
            }),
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
    const { kept } = fitList(things, PROMPT_LIMITS.room - NOT_SHOWN_ROOM);
    const far = shown.length - kept.length;
    const notShown = [
        ...(far > 0 ? [`${far} more, farther away: over the size limit.`] : []),
        ...(keptBack > 0 && spoilers.level === 'left'
            ? [`${keptBack} kept back by the player's spoiler setting: don't guess what they are.`]
            : []),
    ].join(' ');
    if (kept.length === 0 && notShown === '') return null;
    return { things: kept, ...(notShown ? { notShown } : {}) };
}
