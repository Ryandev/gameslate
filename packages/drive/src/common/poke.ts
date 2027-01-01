import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { LuaRam } from './bizhawk.js';
import { pressHold, quietSchema, type Press, type Quiet } from './steps.js';
import { frameDir } from './snapshot-series.js';
import { guard } from '@mabelguide/sdk';

/*
 * `--poke`: writes a value into the console's RAM at a set frame of a BizHawk run, so the screen
 * can show whether the game draws it (the maintainer's "poke and watch", 2026-12-08:
 * docs/emulator-driving.md). Pokes are written into the run's script before it starts and
 * followed blind. A poked run's snapshots are not the game's own state, so they go to a folder
 * of their own, with pokes.json beside them and poked.json in each one taken after a poke.
 * A press on top of a TAS changes the game's course as a poke does, so it is filed the same way:
 * pokes.json and poked.json carry the presses beside the pokes. Which RAM a poke may write, in
 * which byte order, and which buttons a press may hold, are the console's (`PokeRules`).
 */

export const POKE_TYPES = ['u8', 'u16', 'u32', 'f32'] as const;
export type PokeType = (typeof POKE_TYPES)[number];

const isPokeType = (s: string): s is PokeType => POKE_TYPES.some(t => t === s);

const BYTES: Readonly<Record<PokeType, 1 | 2 | 4>> = { u8: 1, u16: 2, u32: 4, f32: 4 };

/** What a console's runs may poke and press: its RAM as the script writes it, and its pad's buttons. */
export interface PokeRules<B extends string = string> {
    ram: LuaRam;
    isButton: (name: string) => name is B;
}

/** Frames after a poke that get a snapshot, beside the one just before it (at its own frame). */
export const POKE_AFTER_FRAMES = [30, 120] as const;

/** One write into the console's RAM at a frame of the run. */
export interface Poke {
    frame: number;
    type: PokeType;
    address: number;
    /** as given: an integer for u8/u16/u32 (negative ones as two's complement), any number for f32 */
    value: number;
    /** rewritten every frame from `frame` until the next poke of the same address, or the run's end */
    hold: boolean;
    reason?: string;
}

const hexAddress = (a: number) => `0x${a.toString(16).padStart(8, '0')}`;

/* the rules parsePoke applies, so a filed poke reads back only if it could have been given */
function filedSchemas<B extends string>(rules: PokeRules<B>) {
    const filedPoke = z
        .object({
            frame: z.number().int().positive(),
            type: z.enum(POKE_TYPES),
            /* as filed: the address as hex, the way the pack and the flag write it */
            address: z
                .string()
                .regex(/^0x[0-9a-f]{8}$/)
                .transform(a => Number.parseInt(a, 16)),
            value: z.number().finite(),
            hold: z.boolean(),
            reason: z.string().optional(),
        })
        .strict()
        .superRefine((p, ctx) => {
            const problem = pokeProblem(rules.ram, p);
            if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
        });
    /* as filed, a press's hold is always written out (Press leaves it to PRESS_FRAMES when not given) */
    const filedPress = z
        .object({
            frame: z.number().int().nonnegative(),
            button: z
                .string()
                .refine((b): boolean => rules.isButton(b), 'not a button of this pad'),
            hold: z.number().int().positive(),
        })
        .strict();
    return z
        .object({
            pokes: z.array(filedPoke),
            presses: z.array(filedPress).min(1).optional(),
            quiets: z.array(quietSchema).min(1).optional(),
        })
        .strict()
        .refine(
            f => f.pokes.length > 0 || f.presses !== undefined || f.quiets !== undefined,
            'it alters nothing',
        );
}

/** What a run does besides play its movie: RAM it writes and buttons it presses. */
export interface Alterations<B extends string = string> {
    pokes: readonly Poke[];
    presses: readonly Press<B>[];
    /** windows where the movie's own input is blanked */
    quiets: readonly Quiet[];
}

const filed = ({ pokes, presses, quiets }: Alterations) => ({
    pokes: pokes.map(p => ({ ...p, address: hexAddress(p.address) })),
    ...(presses.length > 0
        ? { presses: presses.map(p => ({ frame: p.frame, button: p.button, hold: pressHold(p) })) }
        : {}),
    ...(quiets.length > 0 ? { quiets } : {}),
});

const POKE_SPEC =
    /^([1-9]\d*):(\w+)@0x([0-9a-f]{8})=(0x[0-9a-f]+|-?\d+(?:\.\d+)?(?:e[-+]?\d+)?)(:hold)?$/i;

/** The bits BizHawk writes for a poke: an unsigned integer of its width (a float's IEEE bits). */
export function pokeBits(p: Pick<Poke, 'type' | 'value'>): number {
    const bytes = BYTES[p.type];
    if (p.type === 'f32') {
        const b = Buffer.alloc(4);
        b.writeFloatBE(p.value);
        return b.readUInt32BE(0);
    }
    return p.value < 0 ? p.value + 2 ** (bytes * 8) : p.value;
}

/* a value the width can hold: 0..2^n-1, or a negative one down to -2^(n-1) */
function fits(type: PokeType, value: number): boolean {
    if (type === 'f32') {
        const b = Buffer.alloc(4);
        b.writeFloatBE(value);
        return Number.isFinite(b.readFloatBE(0));
    }
    const bits = BYTES[type] * 8;
    return Number.isInteger(value) && value >= -(2 ** (bits - 1)) && value < 2 ** bits;
}

/** What is wrong with a poke's place or value: outside the RAM, off its width, too wide; or nothing. */
export function pokeProblem(
    ram: LuaRam,
    p: Pick<Poke, 'type' | 'address' | 'value'>,
): string | undefined {
    const bytes = BYTES[p.type];
    if (p.address < ram.base || p.address + bytes > ram.base + ram.bytes)
        return `0x${p.address.toString(16)} isn't in ${ram.domain} (${hexAddress(ram.base)}-${hexAddress(ram.base + ram.bytes - 1)})`;
    if (p.address % bytes !== 0) return `a ${p.type} sits on a multiple of ${bytes}`;
    if (!fits(p.type, p.value))
        return `${p.value} doesn't fit a${p.type === 'f32' ? 'n' : ''} ${p.type}`;
    return undefined;
}

/** `1500:u16@0x801cab3a=1234[:hold]`: one poke, checked against the RAM and its width. */
export function parsePokeIn(ram: LuaRam, spec: string, reason?: string): Poke {
    const m = POKE_SPEC.exec(spec);
    const [, frame, type, address, value, hold] = m ?? [];
    guard(
        frame && type && address && value !== undefined,
        `--poke ${spec} isn't <frame>:<${POKE_TYPES.join('|')}>@0x80xxxxxx=<value>[:hold]`,
    );
    guard(isPokeType(type), `--poke ${spec}: ${type} isn't one of ${POKE_TYPES.join(', ')}`);
    const at = Number.parseInt(address, 16);
    const n = Number(value);
    guard(
        !/0x/i.test(value) || type !== 'f32',
        `--poke ${spec}: an f32 is given as a number, not hex`,
    );
    const problem = pokeProblem(ram, { type, address: at, value: n });
    guard(!problem, `--poke ${spec}: ${problem}`);
    return {
        frame: Number(frame),
        type,
        address: at,
        value: n,
        hold: hold !== undefined,
        ...(reason ? { reason } : {}),
    };
}

/** A `--poke-file`: a poke a line, `#` to the end of a line a comment, a reason after the poke. */
export function parsePokeFileIn(ram: LuaRam, text: string, file: string): Poke[] {
    const pokes: Poke[] = [];
    text.split(/\r?\n/).forEach((raw, i) => {
        const line = raw.replace(/#.*$/, '').trim();
        if (line === '') return;
        const [spec = '', ...reason] = line.split(/\s+/);
        try {
            pokes.push(parsePokeIn(ram, spec, reason.join(' ')));
        } catch (e) {
            throw new Error(`${file}:${i + 1}: ${e instanceof Error ? e.message : String(e)}`, {
                cause: e,
            });
        }
    });
    guard(pokes.length !== 0, `${file} has no pokes`);
    return pokes;
}

const overlaps = (a: Poke, b: Poke) =>
    a.address < b.address + BYTES[b.type] && b.address < a.address + BYTES[a.type];

/*
 * Two pokes may share bytes only as the same field (address and type) at different frames: the
 * later one ends an earlier hold. Anything else would leave which write won to the order the
 * script happens to run them.
 */
function checkOverlaps(pokes: readonly Poke[]): void {
    for (const [i, a] of pokes.entries())
        for (const b of pokes.slice(i + 1)) {
            if (!overlaps(a, b)) continue;
            const sameField = a.address === b.address && a.type === b.type;
            guard(
                sameField && a.frame !== b.frame,
                `pokes at ${a.frame} and ${b.frame} both write 0x${a.address.toString(16)}: only the same field at different frames may`,
            );
        }
}

/** The frame a hold stops being rewritten: the next poke of its field, or never (undefined). */
export function holdEnd(p: Poke, pokes: readonly Poke[]): number | undefined {
    const later = pokes
        .filter(q => q.address === p.address && q.type === p.type && q.frame > p.frame)
        .map(q => q.frame);
    return later.length > 0 ? Math.min(...later) : undefined;
}

/**
 * The pokes `--poke` (comma-separated) and `--poke-file` ask for, in frame order; each needs its
 * after-snapshots inside the movie's `length` frames.
 */
export function pokesFromIn(
    ram: LuaRam,
    flags: ReadonlyMap<string, string>,
    length: number,
    read: (file: string) => string,
): Poke[] {
    const flag = flags.get('poke');
    const file = flags.get('poke-file');
    const pokes = [
        ...(flag === undefined ? [] : flag.split(',').map(spec => parsePokeIn(ram, spec))),
        ...(file === undefined ? [] : parsePokeFileIn(ram, read(file), file)),
    ].sort((a, b) => a.frame - b.frame);
    const last = Math.max(...POKE_AFTER_FRAMES);
    for (const p of pokes)
        guard(
            !(p.frame + last > length),
            `the poke at frame ${p.frame} needs its snapshot ${last} frames on, past the movie's ${length} frames`,
        );
    checkOverlaps(pokes);
    return pokes;
}

/**
 * The frames a poked run snapshots: each poke's and press's own (just before the write, or
 * before the pressed frame plays) and those after it.
 */
export function pokeSnapshotFrames(
    pokes: readonly Poke[],
    presses: readonly Press[] = [],
    quiets: readonly Quiet[] = [],
): number[] {
    return [
        ...new Set(
            [...pokes, ...presses, ...quiets].flatMap(p => [
                p.frame,
                ...POKE_AFTER_FRAMES.map(d => p.frame + d),
            ]),
        ),
    ];
}

/* the first frame an alteration changes the game after: undefined for none */
function firstAlteration({ pokes, presses, quiets }: Alterations): number | undefined {
    const frames = [...pokes, ...presses, ...quiets].map(p => p.frame);
    return frames.length > 0 ? Math.min(...frames) : undefined;
}

/**
 * The pokes' own folder name suffix, so a poked run never files into the game's own snapshots.
 * The same writes make the same key, whatever their order or how a value was spelled (-1 or 0xff).
 */
export function pokesKey(
    pokes: readonly Poke[],
    presses: readonly Press[] = [],
    quiets: readonly Quiet[] = [],
): string {
    const writes = [...pokes]
        .sort((a, b) => a.frame - b.frame || a.address - b.address || a.type.localeCompare(b.type))
        .map(p => [p.frame, p.type, p.address, pokeBits(p), p.hold]);
    const pressed = [...presses]
        .sort((a, b) => a.frame - b.frame || a.button.localeCompare(b.button))
        .map(p => [p.frame, p.button, pressHold(p)]);
    /* pokes alone hash as they did before presses, so their runs keep their folders */
    const quieted = [...quiets].sort((a, b) => a.frame - b.frame).map(q => [q.frame, q.through]);
    const what =
        pressed.length > 0 || quieted.length > 0
            ? { writes, pressed, ...(quieted.length > 0 ? { quieted } : {}) }
            : writes;
    return crypto.createHash('sha1').update(JSON.stringify(what)).digest('hex').slice(0, 8);
}

const POKES_FILE = 'pokes.json';
const POKED_FILE = 'poked.json';

/** Files the run's pokes and presses beside its snapshots, before it starts, so a stopped run's are marked too. */
export function writePokes(
    snapshotDir: string,
    pokes: readonly Poke[],
    presses: readonly Press[] = [],
    quiets: readonly Quiet[] = [],
): void {
    fs.mkdirSync(snapshotDir, { recursive: true });
    fs.writeFileSync(
        path.join(snapshotDir, POKES_FILE),
        `${JSON.stringify(filed({ pokes, presses, quiets }), null, 1)}\n`,
    );
}

function readJson(file: string): unknown {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (cause) {
        throw new Error(`${file} isn't JSON`, { cause });
    }
}

/** The pokes and presses filed beside the snapshots in `snapshotDir`, or null for a run that altered nothing. */
export function readAlterationsIn<B extends string>(
    rules: PokeRules<B>,
    snapshotDir: string,
): Alterations<B> | null {
    const file = path.join(snapshotDir, POKES_FILE);
    if (!fs.existsSync(file)) return null;
    const parsed = filedSchemas(rules).safeParse(readJson(file));
    guard(parsed.success, () => `${file} is malformed: ${parsed.error?.message}`);
    const { pokes, presses = [], quiets = [] } = parsed.data;
    return { pokes, presses: presses.map(p => padPress(rules, p)), quiets };
}

/* a filed press, its button narrowed to the pad's (the schema has refused any other) */
function padPress<B extends string>(
    rules: PokeRules<B>,
    p: { frame: number; button: string; hold: number },
): Press<B> {
    const { button } = p;
    guard(rules.isButton(button), `${button} isn't a button of this pad`);
    return { frame: p.frame, button, hold: p.hold };
}

/**
 * Marks the snapshot of `frame` in `dir` with the pokes and presses made before it (the one at
 * a poke's or press's own frame is taken just before it, so isn't); true when it is poked.
 */
export function markPoked(
    dir: string,
    frame: number,
    pokes: readonly Poke[],
    { presses = [], quiets = [] }: Partial<Omit<Alterations, 'pokes'>> = {},
): boolean {
    const before = {
        pokes: pokes.filter(p => p.frame < frame),
        presses: presses.filter(p => p.frame < frame),
        quiets: quiets.filter(q => q.frame < frame),
    };
    if (firstAlteration(before) === undefined) return false;
    fs.writeFileSync(path.join(dir, POKED_FILE), `${JSON.stringify(filed(before))}\n`);
    return true;
}

/**
 * Marks each filed snapshot taken after a poke, from the pokes.json filed beside them before the
 * run started (writePokes), so a stopped or collected run's are marked too.
 */
export function markPokedSnapshotsIn(
    rules: PokeRules,
    snapshotDir: string,
    snapshots: ReadonlyMap<number, string>,
): void {
    const altered = readAlterationsIn(rules, snapshotDir);
    if (!altered) return;
    for (const [frame, dir] of snapshots) markPoked(dir, frame, altered.pokes, altered);
}

/** Whether the snapshot in `dir` carries the marker of one taken after a poke. */
export function isPokedIn(rules: PokeRules, dir: string): boolean {
    const file = path.join(dir, POKED_FILE);
    if (!fs.existsSync(file)) return false;
    const parsed = filedSchemas(rules).safeParse(readJson(file));
    guard(parsed.success, () => `${file} is malformed: ${parsed.error?.message}`);
    return true;
}

/**
 * The frames among `frames` (snapshot folders of `snapshotDir`) taken after a poke: by the run's
 * pokes.json, which is filed before the run starts, so a frame filed by a run that failed before
 * marking it still counts; and by each frame's own poked.json.
 */
export function pokedFramesIn(
    rules: PokeRules,
    snapshotDir: string,
    frames: readonly number[],
): number[] {
    const altered = readAlterationsIn(rules, snapshotDir);
    const first = altered ? firstAlteration(altered) : undefined;
    return frames.filter(
        f => (first !== undefined && f > first) || isPokedIn(rules, frameDir(snapshotDir, f)),
    );
}

/* BizHawk has write_u8 but no write_u8_be: a byte has no byte order */
const accessFn = (ram: LuaRam, bytes: 1 | 2 | 4) =>
    bytes === 1 ? 'u8' : `u${bytes * 8}_${ram.order}`;

/* the Lua test for the frames a poke is due on: one frame, or a hold's run (open-ended or not) */
function luaWhen(poke: Poke, end: number | undefined): string {
    if (!poke.hold) return `n == ${poke.frame}`;
    if (end === undefined) return `n >= ${poke.frame}`;
    return `n >= ${poke.frame} and n < ${end}`;
}

/**
 * The Lua `poke(n)` the snapshot script calls on each frame after any snapshot of it: writes
 * each poke due at frame n in the console's RAM domain, in the byte order the dumps read it,
 * reads it back, and logs it. A read-back that differs logs an error and returns false, which
 * stops the run.
 */
export function pokeLuaIn(ram: LuaRam, pokes: readonly Poke[]): string {
    const lines = pokes.map(p => {
        const at = `0x${(p.address - ram.base).toString(16)}`;
        const fn = accessFn(ram, BYTES[p.type]);
        const bits = pokeBits(p);
        const end = p.hold ? holdEnd(p, pokes) : undefined;
        const when = luaWhen(p, end);
        const what = `${p.type} 0x${p.address.toString(16)} = ${p.value}${p.hold ? ' hold' : ''}`;
        return `  if ${when} then
    memory.write_${fn}(${at}, ${bits})
    if n == ${p.frame} then
      local got = memory.read_${fn}(${at})
      if got ~= ${bits} then note("error poke ${p.frame} ${what}: read back " .. got); return false end
      note("poke " .. n .. " ${what}")
    end
  end`;
    });
    return `local function poke(n)
${lines.join('\n')}
  return true
end
`;
}

/** Where a run files its snapshots, and which frames it takes, once its pokes are known. */
export interface PokedRun {
    snapshotDir: string;
    /** where its `--resume` state is: the game's own snapshots while no poke is behind it */
    resumeDir: string;
    targets: number[];
}

/**
 * A poked run files apart from the game's own snapshots (`<root>-poke-<key>`) and adds each poke's
 * and press's before and after frames to its targets (those a resumed run can still reach). It
 * resumes from its own folder's state when that has one (a stopped poked run kept it), else, at
 * or before the first alteration, from the game's own.
 */
export function planPokedRun(run: {
    root: string;
    pokes: readonly Poke[];
    presses?: readonly Press[];
    quiets?: readonly Quiet[];
    targets: readonly number[];
    resumeFrom: number | undefined;
}): PokedRun {
    const { root, pokes, presses = [], quiets = [], resumeFrom } = run;
    const first = firstAlteration({ pokes, presses, quiets });
    if (first === undefined)
        return { snapshotDir: root, resumeDir: root, targets: [...run.targets] };
    const snapshotDir = `${root}-poke-${pokesKey(pokes, presses, quiets)}`;
    const reachable = pokeSnapshotFrames(pokes, presses, quiets).filter(
        f => resumeFrom === undefined || f > resumeFrom,
    );
    return {
        snapshotDir,
        resumeDir:
            resumeFrom !== undefined &&
            resumeFrom <= first &&
            !fs.existsSync(path.join(frameDir(snapshotDir, resumeFrom), 'bizhawk.state'))
                ? root
                : snapshotDir,
        targets: [...new Set([...run.targets, ...reachable])].sort((a, b) => a - b),
    };
}
