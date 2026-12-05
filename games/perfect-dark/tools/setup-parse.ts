/* Regex readers for a stage's setup*.c: defines, objective blocks, prop tags and AI flag lists. */

export interface Ids {
    has(id: string): boolean;
}

export interface SetupDefs {
    objs: Map<string, number>;
    chrs: Map<string, number>;
}

function parseHex(hex: string): number {
    return Number.parseInt(hex.slice(2), 16);
}

/** `#define <PREFIX>_NAME 0x..` → full name → value (a redefinition keeps its first position). */
export function parseHexDefines(text: string, prefix: string): Map<string, number> {
    const re = new RegExp(`#define\\s+(${prefix}_[A-Z0-9_]+)\\s+(0x[0-9a-fA-F]+)`, 'g');
    const defs = new Map<string, number>();
    for (const [, name = '', hex = ''] of text.matchAll(re)) defs.set(name, parseHex(hex));
    return defs;
}

/** STAGEFLAG_* defines keyed by lower-case name without the prefix, in file order. */
export function parseStageFlags(text: string): Map<string, number> {
    const flags = new Map<string, number>();
    for (const [name, value] of parseHexDefines(text, 'STAGEFLAG')) {
        flags.set(name.slice('STAGEFLAG_'.length).toLowerCase(), value);
    }
    return flags;
}

/** int(s, 0) for the literals the tag regex admits: Python rejects decimal leading zeros. */
function pyIntBase0(s: string): number {
    if (s.startsWith('0x')) return parseHex(s);
    if (/^0+$/.test(s)) return 0;
    if (s.startsWith('0')) throw new Error(`invalid literal for int() with base 0: '${s}'`);
    return Number(s);
}

function resolveId(token: string, defs: Map<string, number>): number | undefined {
    const known = defs.get(token);
    if (known !== undefined) return known;
    return token.startsWith('0x') || /^\d+$/.test(token) ? pyIntBase0(token) : undefined;
}

export const objKey = (tag: number): string => `obj:${tag}`;
export const chrKey = (chr: number): string => `chr:${chr}`;

const TAG_RE = /\btag\(\s*(0x[0-9a-fA-F]+|OBJ_[A-Z0-9_]+|\d+)\s*,/g;
const CHR_PAD_RE = /\bchr\([^,]+,\s*(0x[0-9a-fA-F]+|CHR_[A-Z0-9_]+|\d+)\s*,\s*(PAD_[A-Z0-9_]+)/;
const PAD_RE = /\b(PAD_[A-Z0-9_]+)\b/;
const TAG_LOOKAHEAD_LINES = 11;

function findTaggedPad(lines: string[], from: number, pads: Ids): string | undefined {
    for (let j = from; j < Math.min(from + TAG_LOOKAHEAD_LINES, lines.length); j++) {
        const pad = PAD_RE.exec(lines[j] ?? '')?.[1];
        if (pad !== undefined && pads.has(pad)) return pad;
    }
    return undefined;
}

/** Tagged props (`objKey`) and characters (`chrKey`) → the pad they are placed on. */
export function mapTagsToPads(lines: string[], defs: SetupDefs, pads: Ids): Map<string, string> {
    const placed = new Map<string, string>();
    lines.forEach((ln, i) => {
        for (const [, token = ''] of ln.matchAll(TAG_RE)) {
            const tag = resolveId(token, defs.objs);
            if (tag === undefined) continue;
            const pad = findTaggedPad(lines, i + 1, pads);
            if (pad !== undefined) placed.set(objKey(tag), pad);
        }
        const [, chrToken = '', pad = ''] = CHR_PAD_RE.exec(ln) ?? [];
        if (!pads.has(pad)) return;
        const chr = resolveId(chrToken, defs.chrs);
        if (chr !== undefined) placed.set(chrKey(chr), pad);
    });
    return placed;
}

export interface FlagTargets {
    objs: string[];
    chrs: string[];
    pads: string[];
    rooms: string[];
}

function namesIn(block: string, prefix: string, known: Ids): string[] {
    const re = new RegExp(`\\b(${prefix}_[A-Z0-9_]+)\\b`, 'g');
    return [...block.matchAll(re)].map(m => m[1] ?? '').filter(name => known.has(name));
}

function addUnique(into: string[], items: string[]): void {
    for (const item of items) if (!into.includes(item)) into.push(item);
}

/** For each stage flag an AI list sets: the props, characters, pads and rooms that list names. */
export function collectFlagTargets(
    text: string,
    defs: SetupDefs,
    pads: Ids,
    roomNames: Ids,
): Map<string, FlagTargets> {
    const targets = new Map<string, FlagTargets>();
    for (const block of text.split('endlist')) {
        const flags = [...block.matchAll(/set_stage_flag\(\s*(STAGEFLAG_[A-Z0-9_]+)\s*\)/g)].map(
            m => m[1] ?? '',
        );
        if (flags.length === 0) continue;
        const refs: FlagTargets = {
            objs: namesIn(block, 'OBJ', defs.objs),
            chrs: namesIn(block, 'CHR', defs.chrs),
            pads: namesIn(block, 'PAD', pads),
            rooms: namesIn(block, 'ROOM', roomNames),
        };
        for (const flag of flags) {
            let t = targets.get(flag);
            if (!t) {
                t = { objs: [], chrs: [], pads: [], rooms: [] };
                targets.set(flag, t);
            }
            addUnique(t.objs, refs.objs);
            addUnique(t.chrs, refs.chrs);
            addUnique(t.pads, refs.pads);
            addUnique(t.rooms, refs.rooms);
        }
    }
    return targets;
}

/** Each objective's index and the setup code between beginobjective(...) and endobjective. */
export function parseObjectiveBodies(text: string): Array<{ index: string; body: string }> {
    const re = /beginobjective\(\s*(\d+)\s*,\s*(L_[A-Z0-9_]+)\s*,[^)]+\)(.*?)endobjective/gs;
    return [...text.matchAll(re)].map(([, index = '', , body = '']) => ({ index, body }));
}

export interface ObjectiveHeader {
    index: string;
    langId: string;
    bank: string;
    diffBits: string;
}

export function parseObjectiveHeaders(text: string): ObjectiveHeader[] {
    const re = /beginobjective\(\s*(\d+)\s*,\s*(L_([A-Z0-9]+)_(\d+))\s*,\s*([^)]+\)?)\s*\)/g;
    return [...text.matchAll(re)].map(
        ([, index = '', langId = '', bank = '', , diffBits = '']) => ({
            index,
            langId,
            bank,
            diffBits,
        }),
    );
}

export function findSpawnPad(text: string): string | undefined {
    return /spawn\((PAD_[A-Z0-9_]+)\)/.exec(text)?.[1];
}
