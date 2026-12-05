/*
 * Builds check-notes.json from the parsed SoH source: per-location chest/Gold Skulltula notes and
 * the collectible sets (Gold Skulltulas, Pieces of Heart, chests) in the @gameslate/sdk shape.
 */
import type { Location, SceneInfo } from './parse.js';
import { exprToNeeds, humanize } from './needs.js';
import { pyIntBase0, pyIntDecimal, pyRe } from '../../shared/tools/py-text.js';

export const SOH_REPO = 'HarbourMasters/Shipwright';
export const SOH_TAG = '9.1.2';
/* The same build the memory offsets are verified against */
export const SOH_SHA = '0dc6989438d29513b960866539f63455701d296f';

export interface SohParsed {
    scenes: Map<string, SceneInfo>;
    locs: Location[];
    logic: Map<string, string[]>;
}

/** locationId -> scene file key, in the order Python's dict held it. */
export type LocMap = Map<string, string>;

interface CheckNote {
    name: string;
    needs?: string[][];
}

interface SceneBucket {
    chests: Map<string, CheckNote>;
    gs: Map<string, CheckNote>;
}

interface RawBase {
    name: string;
    scene: number;
    sceneName: string;
    locationId?: string;
    needs?: string[][];
}

type RawTrack =
    | { track: 'gs'; area: number; mask: number }
    | { track: 'chest' | 'collect' | 'itemGetInf'; flag: number }
    | { track: 'untracked' };

type RawEntry = RawBase & RawTrack;

interface BitCondition {
    bit: { set: string; index: number; mask: number };
}

export interface CollectibleEntry {
    id: string;
    name: string;
    locationId?: string;
    locationName: string;
    collectedBy?: BitCondition;
    needs?: string[][];
}

const isVanilla = (l: Location): boolean =>
    l.quest === 'RCQUEST_VANILLA' || l.quest === 'RCQUEST_BOTH';

function withNeeds<T extends object>(entry: T, logic: Map<string, string[]>, rc: string): T {
    const needs = exprToNeeds(logic.get(rc) ?? []);
    return needs === null ? entry : { ...entry, needs };
}

function buildLocations(parsed: SohParsed, locMap: LocMap): Map<string, SceneBucket> {
    const byScene = new Map<string, SceneBucket>();
    for (const l of parsed.locs) {
        const sc = isVanilla(l) ? parsed.scenes.get(l.scene)?.key : undefined;
        if (!sc) continue;
        const entry = withNeeds<CheckNote>({ name: l.name }, parsed.logic, l.rc);
        const bucket = byScene.get(sc) ?? { chests: new Map(), gs: new Map() };
        byScene.set(sc, bucket);
        const notes = l.kind === 'chest' ? bucket.chests : bucket.gs;
        const key = String(l.flag);
        if (!notes.has(key)) notes.set(key, entry);
    }
    const locations = new Map<string, SceneBucket>();
    for (const [lid, sc] of locMap) {
        const bucket = byScene.get(sc);
        if (bucket) locations.set(lid, bucket);
    }
    return locations;
}

function firstLocationPerScene(locMap: LocMap): Map<string, string> {
    const sceneToLoc = new Map<string, string>();
    for (const [lid, sk] of locMap) {
        if (!sceneToLoc.has(sk)) sceneToLoc.set(sk, lid);
    }
    return sceneToLoc;
}

function rawBase(
    parsed: SohParsed,
    sceneToLoc: Map<string, string>,
    l: Location,
): RawBase | undefined {
    const sc = parsed.scenes.get(l.scene);
    if (!sc) return undefined;
    const locationId = sceneToLoc.get(sc.key);
    const e: RawBase = { name: l.name, scene: sc.num, sceneName: humanize(l.scene) };
    return withNeeds(locationId === undefined ? e : { ...e, locationId }, parsed.logic, l.rc);
}

const AREA_LITERAL = /^(?:0x[0-9A-Fa-f]+|\p{Nd}+)$/u;
const ITEM_GET_INF = pyRe('ItemGetInf\\(({d}+)\\)');

/* gsFlags byte = the explicit GSToken area argument after the name, else the scene number. */
function gsTrack(l: Location, scene: number): RawTrack {
    const ni = l.args.findIndex(a => a.startsWith('"'));
    const tail = l.args.slice(ni + 1).filter(a => AREA_LITERAL.test(a));
    const area = tail[0] === undefined ? scene : pyIntBase0(tail[0]);
    return { track: 'gs', area, mask: l.flag };
}

/* Grottos share one scene's collect flags, so their hearts are tracked another way. */
function heartTrack(l: Location): RawTrack {
    if (l.kind === 'chest') return { track: 'chest', flag: l.flag };
    if (l.kind === 'collect' && l.scene !== 'SCENE_GROTTOS')
        return { track: 'collect', flag: l.flag };
    const m = ITEM_GET_INF.exec(l.args.join(' '));
    return m ? { track: 'itemGetInf', flag: pyIntDecimal(m[1] ?? '') } : { track: 'untracked' };
}

/** Every vanilla Gold Skulltula and Piece of Heart, with how its collected state is tracked. */
function buildCollectibles(
    parsed: SohParsed,
    sceneToLoc: Map<string, string>,
): { gs: RawEntry[]; hearts: RawEntry[] } {
    const gs: RawEntry[] = [];
    const hearts: RawEntry[] = [];
    for (const l of parsed.locs) {
        const e = isVanilla(l) ? rawBase(parsed, sceneToLoc, l) : undefined;
        if (e === undefined) continue;
        if (l.kind === 'gs') gs.push({ ...e, ...gsTrack(l, e.scene) });
        else if (l.args.includes('RG_PIECE_OF_HEART')) hearts.push({ ...e, ...heartTrack(l) });
    }
    return { gs, hearts };
}

/** Every vanilla chest, in the same raw shape as the hearts. */
function allChests(parsed: SohParsed, sceneToLoc: Map<string, string>): RawEntry[] {
    const out: RawEntry[] = [];
    for (const l of parsed.locs) {
        if (l.kind !== 'chest' || !isVanilla(l)) continue;
        const e = rawBase(parsed, sceneToLoc, l);
        if (e) out.push({ ...e, track: 'chest', flag: l.flag });
    }
    return out;
}

const FLAG_BITS_PER_BYTE = 8;
const SCENE_FLAG_BYTES = 4;

/* Floor division and a non-negative remainder, as Python's >> 3 and & 7 give for any int. */
function bit(set: string, flagBit: number, byteOffset = 0): BitCondition {
    const index = byteOffset + Math.floor(flagBit / FLAG_BITS_PER_BYTE);
    const shift = ((flagBit % FLAG_BITS_PER_BYTE) + FLAG_BITS_PER_BYTE) % FLAG_BITS_PER_BYTE;
    return { bit: { set, index, mask: 2 ** shift } };
}

/**
 * The @gameslate/sdk condition matching the OoT decoder's v2 flag sets: gs = gsFlags bytes;
 * chests/collect = SavedSceneFlags words flattened 4 bytes per scene; itemGetInf = u16 words as
 * little-endian bytes. undefined = not tracked.
 */
function collectedBy(raw: RawEntry): BitCondition | undefined {
    switch (raw.track) {
        case 'gs':
            return { bit: { set: 'gs', index: raw.area, mask: raw.mask } };
        case 'chest':
            return bit('chests', raw.flag, raw.scene * SCENE_FLAG_BYTES);
        case 'collect':
            return bit('collect', raw.flag, raw.scene * SCENE_FLAG_BYTES);
        case 'itemGetInf':
            return bit('itemGetInf', raw.flag);
        case 'untracked':
            return undefined;
    }
}

function entryIdParts(raw: RawEntry, n: number): [number, number] {
    switch (raw.track) {
        case 'gs':
            return [raw.area, raw.mask];
        case 'chest':
        case 'collect':
        case 'itemGetInf':
            return [raw.flag, n];
        case 'untracked':
            return [n, n];
    }
}

function toEntry(raw: RawEntry, kind: string, n: number): CollectibleEntry {
    const [a, b] = entryIdParts(raw, n);
    const cond = collectedBy(raw);
    return {
        id: `${kind}-${raw.scene}-${a}-${b}`,
        name: raw.name.startsWith('GS ') ? raw.name.slice('GS '.length) : raw.name,
        ...(raw.locationId ? { locationId: raw.locationId } : {}),
        locationName: raw.sceneName,
        ...(cond ? { collectedBy: cond } : {}),
        ...(raw.needs === undefined ? {} : { needs: raw.needs }),
    };
}

function toEntries(raws: RawEntry[], kind: string): CollectibleEntry[] {
    const entries = raws.map((r, i) => toEntry(r, kind, i));
    if (new Set(entries.map(e => e.id)).size !== entries.length) {
        throw new Error(`duplicate collectible ids in ${kind}`);
    }
    return entries;
}

export interface CheckNotes {
    schemaVersion: number;
    gameId: string;
    source: { repo: string; tag: string; sha: string };
    locations: Map<string, SceneBucket>;
    collectibleSets: {
        gs: CollectibleEntry[];
        hearts: CollectibleEntry[];
        chests: CollectibleEntry[];
    };
}

export function buildCheckNotes(parsed: SohParsed, locMap: LocMap): CheckNotes {
    const sceneToLoc = firstLocationPerScene(locMap);
    const col = buildCollectibles(parsed, sceneToLoc);
    return {
        schemaVersion: 3,
        gameId: 'ship-of-harkinian',
        source: { repo: SOH_REPO, tag: SOH_TAG, sha: SOH_SHA },
        locations: buildLocations(parsed, locMap),
        collectibleSets: {
            gs: toEntries(col.gs, 'gs'),
            hearts: toEntries(col.hearts, 'hearts'),
            chests: toEntries(allChests(parsed, sceneToLoc), 'chests'),
        },
    };
}
