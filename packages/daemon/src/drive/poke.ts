import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { isPadInput, pressHold, type PadInput, type Press, type Quiet } from './boot-steps.js';
import { frameDir } from './inexact-snapshot.js';

/*
 * `--poke`: writes a value into the console's RAM at a set frame of a BizHawk run, so the screen
 * can show whether the game draws it (the maintainer's "poke and watch", 2026-12-08:
 * docs/emulator-driving.md). Pokes are written into the run's script before it starts and
 * followed blind. A poked run's snapshots are not the game's own state, so they go to a folder
 * of their own, with pokes.json beside them and poked.json in each one taken after a poke.
 * A press on top of a TAS (press.ts) changes the game's course as a poke does, so it is filed
 * the same way: pokes.json and poked.json carry the presses beside the pokes.
 */

export const POKE_TYPES = ['u8', 'u16', 'u32', 'f32'] as const;
export type PokeType = (typeof POKE_TYPES)[number];

const isPokeType = (s: string): s is PokeType => POKE_TYPES.some(t => t === s);

const BYTES: Readonly<Record<PokeType, 1 | 2 | 4>> = { u8: 1, u16: 2, u32: 4, f32: 4 };

const KSEG0 = 0x80000000;
const RDRAM_BYTES = 0x800000;

/** Frames after a poke that get a snapshot, beside the one just before it (at its own frame). */
export const POKE_AFTER_FRAMES = [30, 120] as const;

const pokeFields = z
    .object({
        frame: z.number().int().positive(),
        type: z.enum(POKE_TYPES),
        address: z
            .number()
            .int()
            .min(KSEG0)
            .max(KSEG0 + RDRAM_BYTES - 1),
        /** as given: an integer for u8/u16/u32 (negative ones as two's complement), any number for f32 */
        value: z.number().finite(),
        /** rewritten every frame from `frame` until the next poke of the same address, or the run's end */
        hold: z.boolean(),
        reason: z.string().optional(),
    })
    .strict();

/** One write into RDRAM at a frame of the run. */
export type Poke = z.infer<typeof pokeFields>;

/* the rules parsePoke applies, so a filed poke reads back only if it could have been given */
const fitsItsWidth = (p: Pick<Poke, 'type' | 'address' | 'value'>, ctx: z.RefinementCtx) => {
    const problem = pokeProblem(p);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
};

/* as filed: the address as hex, the way the pack and the flag write it */
const filedPokeSchema = pokeFields
    .extend({
        address: z
            .string()
            .regex(/^0x80[0-7][0-9a-f]{5}$/)
            .transform(a => Number.parseInt(a, 16)),
    })
    .superRefine(fitsItsWidth);
const filedPressSchema = z
    .object({
        frame: z.number().int().nonnegative(),
        button: z.custom<PadInput>(b => typeof b === 'string' && isPadInput(b)),
        hold: z.number().int().positive(),
    })
    .strict();
const pokesFileSchema = z
    .object({
        pokes: z.array(filedPokeSchema),
        presses: z.array(filedPressSchema).min(1).optional(),
        quiets: z
            .array(
                z
                    .object({ frame: z.number().int().nonnegative(), through: z.number().int() })
                    .strict(),
            )
            .min(1)
            .optional(),
    })
    .strict()
    .refine(
        f => f.pokes.length > 0 || f.presses !== undefined || f.quiets !== undefined,
        'it alters nothing',
    );

/** What a run does besides play its movie: RAM it writes and buttons it presses. */
export interface Alterations {
    pokes: readonly Poke[];
    presses: readonly Press[];
    /** windows where the movie's own input is blanked (press.ts) */
    quiets: readonly Quiet[];
}

const hexAddress = (a: number) => `0x${a.toString(16).padStart(8, '0')}`;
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

/** What is wrong with a poke's place or value: outside RDRAM, off its width, too wide; or nothing. */
export function pokeProblem(p: Pick<Poke, 'type' | 'address' | 'value'>): string | undefined {
    const bytes = BYTES[p.type];
    if (p.address < KSEG0 || p.address + bytes > KSEG0 + RDRAM_BYTES)
        return `0x${p.address.toString(16)} isn't in RDRAM (0x80000000-0x807fffff)`;
    if (p.address % bytes !== 0) return `a ${p.type} sits on a multiple of ${bytes}`;
    if (!fits(p.type, p.value))
        return `${p.value} doesn't fit a${p.type === 'f32' ? 'n' : ''} ${p.type}`;
    return undefined;
}

/** `1500:u16@0x801cab3a=1234[:hold]`: one poke, checked against RDRAM and its width. */
export function parsePoke(spec: string, reason?: string): Poke {
    const m = POKE_SPEC.exec(spec);
    const [, frame, type, address, value, hold] = m ?? [];
    if (!frame || !type || !address || value === undefined)
        throw new Error(
            `--poke ${spec} isn't <frame>:<${POKE_TYPES.join('|')}>@0x80xxxxxx=<value>[:hold]`,
        );
    if (!isPokeType(type))
        throw new Error(`--poke ${spec}: ${type} isn't one of ${POKE_TYPES.join(', ')}`);
    const at = Number.parseInt(address, 16);
    const n = Number(value);
    if (/0x/i.test(value) && type === 'f32')
        throw new Error(`--poke ${spec}: an f32 is given as a number, not hex`);
    const problem = pokeProblem({ type, address: at, value: n });
    if (problem) throw new Error(`--poke ${spec}: ${problem}`);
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
export function parsePokeFile(text: string, file: string): Poke[] {
    const pokes: Poke[] = [];
    text.split(/\r?\n/).forEach((raw, i) => {
        const line = raw.replace(/#.*$/, '').trim();
        if (line === '') return;
        const [spec = '', ...reason] = line.split(/\s+/);
        try {
            pokes.push(parsePoke(spec, reason.join(' ')));
        } catch (e) {
            throw new Error(`${file}:${i + 1}: ${e instanceof Error ? e.message : String(e)}`, {
                cause: e,
            });
        }
    });
    if (pokes.length === 0) throw new Error(`${file} has no pokes`);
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
            if (!sameField || a.frame === b.frame)
                throw new Error(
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
export function pokesFrom(
    flags: ReadonlyMap<string, string>,
    length: number,
    read: (file: string) => string,
): Poke[] {
    const flag = flags.get('poke');
    const file = flags.get('poke-file');
    const pokes = [
        ...(flag === undefined ? [] : flag.split(',').map(spec => parsePoke(spec))),
        ...(file === undefined ? [] : parsePokeFile(read(file), file)),
    ].sort((a, b) => a.frame - b.frame);
    const last = Math.max(...POKE_AFTER_FRAMES);
    for (const p of pokes)
        if (p.frame + last > length)
            throw new Error(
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
export function readAlterations(snapshotDir: string): Alterations | null {
    const file = path.join(snapshotDir, POKES_FILE);
    if (!fs.existsSync(file)) return null;
    const parsed = pokesFileSchema.safeParse(readJson(file));
    if (!parsed.success) throw new Error(`${file} is malformed: ${parsed.error.message}`);
    const { pokes, presses = [], quiets = [] } = parsed.data;
    return { pokes, presses, quiets };
}

/** The pokes filed beside the snapshots in `snapshotDir`, or null for a run that altered nothing. */
export function readPokes(snapshotDir: string): readonly Poke[] | null {
    return readAlterations(snapshotDir)?.pokes ?? null;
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
export function markPokedSnapshots(
    snapshotDir: string,
    snapshots: ReadonlyMap<number, string>,
): void {
    const altered = readAlterations(snapshotDir);
    if (!altered) return;
    for (const [frame, dir] of snapshots) markPoked(dir, frame, altered.pokes, altered);
}

/** Whether the snapshot in `dir` carries the marker of one taken after a poke. */
export function isPoked(dir: string): boolean {
    const file = path.join(dir, POKED_FILE);
    if (!fs.existsSync(file)) return false;
    const parsed = pokesFileSchema.safeParse(readJson(file));
    if (!parsed.success) throw new Error(`${file} is malformed: ${parsed.error.message}`);
    return true;
}

/**
 * The frames among `frames` (snapshot folders of `snapshotDir`) taken after a poke: by the run's
 * pokes.json, which is filed before the run starts, so a frame filed by a run that failed before
 * marking it still counts; and by each frame's own poked.json.
 */
export function pokedFrames(snapshotDir: string, frames: readonly number[]): number[] {
    const altered = readAlterations(snapshotDir);
    const first = altered ? firstAlteration(altered) : undefined;
    return frames.filter(
        f => (first !== undefined && f > first) || isPoked(frameDir(snapshotDir, f)),
    );
}

/* BizHawk has write_u8 but no write_u8_be: a byte has no byte order */
const writeFn = (bytes: 1 | 2 | 4) => (bytes === 1 ? 'u8' : `u${bytes * 8}_be`);

/**
 * The Lua `poke(n)` the snapshot script calls on each frame after any snapshot of it: writes
 * each poke due at frame n in the RDRAM domain, big-endian as the dumps read it, reads it back,
 * and logs it. A read-back that differs logs an error and returns false, which stops the run.
 */
export function pokeLua(pokes: readonly Poke[]): string {
    const lines = pokes.map(p => {
        const at = `0x${(p.address - KSEG0).toString(16)}`;
        const fn = writeFn(BYTES[p.type]);
        const bits = pokeBits(p);
        const end = p.hold ? holdEnd(p, pokes) : undefined;
        const when = !p.hold
            ? `n == ${p.frame}`
            : end === undefined
              ? `n >= ${p.frame}`
              : `n >= ${p.frame} and n < ${end}`;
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
