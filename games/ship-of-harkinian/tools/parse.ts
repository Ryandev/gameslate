/*
 * Parsers for the three parts of the Ship of Harkinian source the check notes need: the scene
 * table, the randomizer location list and the per-region access logic. They take file text, not
 * paths, so tests can feed hand-written snippets (SoH has no licence: never copy its code here).
 */
import {
    pyIntBase0,
    PyValueError,
    pyRe,
    pySplit,
    pyStrip,
    pyStripChars,
} from '../../shared/tools/py-text.js';

export interface SceneInfo {
    key: string;
    num: number;
}

export type LocationKind = 'chest' | 'gs' | 'collect' | 'base';

export interface Location {
    rc: string;
    kind: LocationKind;
    quest: string;
    scene: string;
    flag: number;
    name: string;
    args: string[];
}

export interface Shape {
    scene: string;
    flag: number;
    name: string;
}

const DEFINE_SCENE = pyRe('DEFINE_SCENE\\({s}*({w}+){s}*,{s}*{w}+{s}*,{s}*(SCENE_{w}+)', 'g');

/** SCENE_* enum -> scene file key and number. Numbers follow table order (= enum value). */
export function parseSceneTable(text: string): Map<string, SceneInfo> {
    const out = new Map<string, SceneInfo>();
    let num = 0;
    for (const m of text.matchAll(DEFINE_SCENE)) {
        const [, key = '', scene = ''] = m;
        out.set(scene, { key, num });
        num++;
    }
    return out;
}

/** Top-level comma split of a C argument list; quotes toggle without escape handling, as SoH needs. */
export function splitArgs(s: string): string[] {
    const args: string[] = [];
    let depth = 0;
    let cur = '';
    let inStr = false;
    for (const ch of s) {
        if (ch === '"') inStr = !inStr;
        if (!inStr) {
            if (ch === '(' || ch === '{') depth++;
            else if (ch === ')' || ch === '}') depth--;
            else if (ch === ',' && depth === 0) {
                args.push(pyStrip(cur));
                cur = '';
                continue;
            }
        }
        cur += ch;
    }
    if (cur !== '') args.push(pyStrip(cur));
    return args;
}

/* Index just past the ")" closing a call whose arguments start at `start`, or the text end. */
function callEnd(text: string, start: number): number {
    let depth = 1;
    let k = start;
    let inStr = false;
    while (k < text.length && depth > 0) {
        const ch = text.charAt(k);
        if (ch === '"') inStr = !inStr;
        else if (!inStr) {
            if (ch === '(') depth++;
            else if (ch === ')') depth--;
        }
        k++;
    }
    return k;
}

/** The argument strings of every balanced `fn(...)` call in text. */
export function calls(text: string, fn: string): string[] {
    const res: string[] = [];
    const needle = `${fn}(`;
    let i = text.indexOf(needle);
    while (i >= 0) {
        const j = i + needle.length;
        const k = callEnd(text, j);
        res.push(text.slice(j, k - 1));
        i = text.indexOf(needle, k);
    }
    return res;
}

/** Scene, flag and name by argument shape: SoH has several Location:: overloads. */
export function shape(p: string[]): Shape | undefined {
    const scene = p.find(a => a.startsWith('SCENE_'));
    const ni = p.findIndex(a => a.startsWith('"'));
    const flagArg = p[ni - 1];
    const nameArg = p[ni];
    if (scene === undefined || ni <= 0 || flagArg === undefined || nameArg === undefined) {
        return undefined;
    }
    try {
        return { scene, flag: pyIntBase0(flagArg), name: pyStripChars(nameArg, '"') };
    } catch (e) {
        if (e instanceof PyValueError) return undefined;
        throw e;
    }
}

const LOCATION_PASSES: Array<{ fn: string; kind: LocationKind; requires: string }> = [
    { fn: 'Location::Chest', kind: 'chest', requires: 'ACTOR_EN_BOX' },
    { fn: 'Location::GSToken', kind: 'gs', requires: '' },
    { fn: 'Location::Collectable', kind: 'collect', requires: 'RG_PIECE_OF_HEART' },
    { fn: 'Location::Base', kind: 'base', requires: 'RG_PIECE_OF_HEART' },
];

/** Chests, Gold Skulltulas and Pieces of Heart from location_list.cpp. */
export function parseLocations(text: string): Location[] {
    const out: Location[] = [];
    for (const { fn, kind, requires } of LOCATION_PASSES) {
        for (const a of calls(text, fn)) {
            const p = splitArgs(a);
            if (requires !== '' && !p.includes(requires)) continue;
            const sh = shape(p);
            /* shape() found the name at index >= 1, so rc and quest exist */
            const [rc, quest] = p;
            if (sh && rc !== undefined && quest !== undefined) {
                out.push({
                    rc,
                    kind,
                    quest,
                    scene: sh.scene,
                    flag: sh.flag,
                    name: sh.name,
                    args: p,
                });
            }
        }
    }
    return out;
}

/** RC_* -> raw access expressions (a check can appear in several regions), over all logic files. */
export function parseLogic(texts: Iterable<string>): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const text of texts) {
        for (const a of calls(text, 'LOCATION')) {
            const [rc, ...rest] = splitArgs(a);
            if (rc === undefined || rest.length === 0 || !rc.startsWith('RC_')) continue;
            const exprs = out.get(rc) ?? [];
            exprs.push(pySplit(rest.join(',')).join(' '));
            out.set(rc, exprs);
        }
    }
    return out;
}
