import { z } from 'zod';
import { guestToRa } from '../n64-address.js';
import { GameStateSchema, type GameState } from '../types.js';

/*
 * `gameslate-plugin verify`: run a game to a known moment, read what the plugin reports through
 * a local GameSlate daemon, and check it against what the moment shows (`verify.json`). For an
 * emulated console the emulator's own memory reads are a second opinion on the plugin's: RetroArch
 * answers READ_CORE_RAM with RetroAchievements' addressing, independent of GameSlate's.
 * The steps take their effects as parameters (verify-effects.ts has the real ones).
 */

const Hex = z
    .string()
    .regex(/^0x[0-9a-fA-F]{1,8}$/, 'a hex address such as 0x801EF6AA')
    .transform(h => Number.parseInt(h, 16));

const Expected = z.union([z.number(), z.object({ min: z.number(), max: z.number() })]);

/** A guest value to watch while driving: `{ "peek": "0x800dc50c:4", "equals": 4 }`. */
const PeekCheck = z.object({
    peek: z.string().regex(/^0x[0-9a-fA-F]{1,8}:[124]$/, 'a guest address and size: 0x800dc50c:4'),
    equals: z.number().int(),
});
type PeekCheck = z.infer<typeof PeekCheck>;

/** What a moment must read: the plugin's state, field by field (counters exact or in a range). */
const ExpectSchema = z.object({
    phase: z.string().optional(),
    locationId: z.string().optional(),
    difficulty: z.string().optional(),
    variant: z.string().optional(),
    roomId: z.number().int().optional(),
    counters: z.record(z.string(), Expected).default({}),
    /** what the inventory must hold, must not hold, or must hold exactly (any order) */
    inventory: z
        .object({
            has: z.array(z.string()).default([]),
            lacks: z.array(z.string()).default([]),
            exactly: z.array(z.string()).optional(),
        })
        .optional(),
    /** the equipped item, or null for nothing */
    equipped: z.string().nullable().optional(),
    /** flags that must read true or false (a flag the state doesn't report is a mismatch) */
    flags: z.record(z.string(), z.boolean()).default({}),
});

/** Wait on the plugin's own state, for moments no fixed address shows (a PlayState that moves):
 * `{ "state": { "phase": "in_stage", "locationId": "lost_woods_intro" } }`. */
const StateCheck = z.object({ state: ExpectSchema });
/* `times`: how many reads in a row must match. Transitions can pass through a state for a frame
 * (MM's opening reads as gameplay between its scripted shots), which shouldn't count. */
const Times = { times: z.number().int().min(1).default(1) };
const WaitCheck = z.union([PeekCheck.extend(Times), StateCheck.extend(Times)]);
type WaitCheck = z.infer<typeof WaitCheck>;

/* One step of driving the game to its moment, run through `gameslate drive`. */
const StepSchema = z.union([
    z.object({
        /** a key (X keysym name) to press, once, or until a value matches; several keys take
         * turns (a map where Start selects and A reads on through the briefing) */
        press: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
        holdMs: z.number().int().min(0).default(100),
        until: WaitCheck.optional(),
        everyMs: z.number().int().min(0).default(2000),
        maxTries: z.number().int().min(1).default(20),
    }),
    z.object({
        waitFor: WaitCheck,
        timeoutMs: z.number().int().min(0).default(30_000),
        everyMs: z.number().int().min(100).default(1000),
    }),
    /** the screen the game drew, saved under this name beside the spec */
    z.object({ frame: z.string().min(1) }),
    /** a pause, for screens nothing in memory marks (a boot, a menu's fade) */
    z.object({ waitMs: z.number().int().min(0) }),
]);
export type VerifyStep = z.infer<typeof StepSchema>;

/* the web app's tabs; one missing for a game (a pack without missions) is reported, not an error */
const UI_TABS = ['Map', 'Inventory', 'Missions', 'Ref'] as const;

export const VerifySpecSchema = z.object({
    /** the game id the daemon must report */
    game: z.string().min(1),
    /** RetroArch with a core, a ROM and a save state slot, loaded on start (no input needed) */
    retroarch: z
        .object({
            binary: z.string(),
            core: z.string(),
            rom: z.string(),
            stateSlot: z.number().int().min(0).max(999),
            /** run RetroArch through this; by default GameSlate's launch wrapper (`gameslate`
             * `run --`), since GameSlate reads only games launched through it */
            launchPrefix: z.array(z.string()).default([]),
            /** a config appended to RetroArch's, which must turn network commands on */
            config: z.string().optional(),
            port: z.number().int().default(55355),
        })
        .optional(),
    /** any emulator, started with this command (the ROM on its command line, so the core finds it) */
    emulator: z
        .object({
            command: z.array(z.string()).min(1),
            /** as for RetroArch: by default through GameSlate's launch wrapper */
            launchPrefix: z.array(z.string()).default([]),
        })
        .optional(),
    /** GameSlate's `dist/gameslate.mjs`, whose `drive` commands run the steps */
    gameslate: z.string().optional(),
    /** how to get to the moment: keys, waits on values, screenshots (docs/emulator-driving.md) */
    steps: z.array(StepSchema).default([]),
    daemon: z.object({ url: z.string().default('ws://localhost:4310/ws') }).default({}),
    /** the GameSlate page to screenshot beside the game: a URL (with its `#token=`), or the URL and
     * the tabs to open and screenshot one by one at the moment */
    ui: z
        .union([
            z.string().transform(url => ({ url, tabs: [...UI_TABS] })),
            z.object({ url: z.string(), tabs: z.array(z.string().min(1)).default([...UI_TABS]) }),
        ])
        .optional(),
    /** how long to let the game run before reading */
    settleMs: z.number().int().min(0).default(5000),
    timeoutMs: z.number().int().min(1000).default(60_000),
    expect: ExpectSchema,
    /** values to read through the emulator too: each must equal the plugin's counter */
    memory: z
        .array(
            z
                .object({
                    address: Hex,
                    size: z.union([z.literal(1), z.literal(2), z.literal(4)]),
                    signed: z.boolean().default(false),
                    counter: z.string(),
                })
                .refine(m => m.address % m.size === 0, {
                    message: 'a memory address must be aligned to its size',
                }),
        )
        .default([]),
});
export type VerifySpec = z.infer<typeof VerifySpecSchema>;
type MemoryCheck = VerifySpec['memory'][number];

/**
 * What the emulator is started through: the spec's own prefix, else GameSlate's launch wrapper
 * (`node <gameslate> run --`). GameSlate reads memory only from games launched through it
 * ("Closing the sandbox" item 4), so an emulator started bare would never be read.
 */
export function launchPrefixFor(
    launchPrefix: readonly string[],
    gameslate: string | undefined,
    nodePath: string,
): string[] {
    if (launchPrefix.length > 0) return [...launchPrefix];
    if (gameslate === undefined) {
        throw new Error(
            'GameSlate reads only games launched through it: give "gameslate" (its dist/gameslate.mjs) or a "launchPrefix"',
        );
    }
    return [nodePath, gameslate, 'run', '--'];
}

/**
 * `${NAME}` in any string of a spec, from the environment, so a spec can be shared without one
 * machine's paths (`"${GOPHER64}"`, `"${N64_ROMS}/Mario Kart 64 (U).z64"`). Throws on a name that
 * isn't set.
 */
export function expandEnv(value: unknown, env: Record<string, string | undefined>): unknown {
    if (typeof value === 'string')
        return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => {
            const set = env[name];
            if (set === undefined) throw new Error(`the spec uses \${${name}}, which isn't set`);
            return set;
        });
    if (Array.isArray(value)) return value.map(v => expandEnv(v, env));
    if (typeof value === 'object' && value !== null)
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expandEnv(v, env)]));
    return value;
}

type Scalar = string | number | undefined;

/** What doesn't match: one line each. */
export function stateMismatches(expect: VerifySpec['expect'], state: GameState): string[] {
    const out: string[] = [];
    const same = (what: string, want: Scalar, got: Scalar) => {
        if (want !== undefined && want !== got)
            out.push(`${what}: expected ${String(want)}, got ${String(got)}`);
    };
    same('phase', expect.phase, state.phase);
    same('location', expect.locationId, state.locationId);
    same('difficulty', expect.difficulty, state.difficulty);
    same('variant', expect.variant, state.variant);
    same('room', expect.roomId, state.position?.roomId);
    for (const [id, want] of Object.entries(expect.counters)) {
        const got = state.counters?.[id];
        if (got === undefined) out.push(`counter ${id}: not reported`);
        else if (typeof want === 'number') same(`counter ${id}`, want, got);
        else if (got < want.min || got > want.max)
            out.push(`counter ${id}: expected ${want.min}..${want.max}, got ${got}`);
    }
    out.push(...inventoryMismatches(expect.inventory, state.inventory));
    out.push(...equippedAndFlagMismatches(expect, state));
    return out;
}

function equippedAndFlagMismatches(expect: VerifySpec['expect'], state: GameState): string[] {
    const out: string[] = [];
    if (expect.equipped !== undefined && expect.equipped !== (state.equipped ?? null))
        out.push(
            `equipped: expected ${expect.equipped ?? 'nothing'}, got ${state.equipped ?? 'nothing'}`,
        );
    for (const [id, want] of Object.entries(expect.flags)) {
        const got = state.flags[id];
        if (got === undefined) out.push(`flag ${id}: not reported`);
        else if (got !== want) out.push(`flag ${id}: expected ${String(want)}, got ${String(got)}`);
    }
    return out;
}

function inventoryMismatches(
    want: VerifySpec['expect']['inventory'],
    got: readonly string[] | undefined,
): string[] {
    if (!want) return [];
    if (got === undefined) return ['inventory: not reported'];
    const held = new Set(got);
    const out = [
        ...want.has.filter(id => !held.has(id)).map(id => `inventory: missing ${id}`),
        ...want.lacks.filter(id => held.has(id)).map(id => `inventory: has ${id}, expected not`),
    ];
    if (want.exactly) {
        const expected = new Set(want.exactly);
        const extra = got.filter(id => !expected.has(id));
        const missing = want.exactly.filter(id => !held.has(id));
        if (extra.length || missing.length)
            out.push(
                `inventory: expected exactly [${want.exactly.join(', ')}], got [${got.join(', ')}]`,
            );
    }
    return out;
}

/** RetroArch's network command reading a value with RetroAchievements' addressing. */
export function readCoreRamCommand(check: Pick<MemoryCheck, 'address' | 'size'>): string {
    return `READ_CORE_RAM ${guestToRa(check.address, check.size).toString(16)} ${check.size}`;
}

/** The value in RetroArch's reply (bytes in the emulator's little-endian words), or why not. */
export function valueFromReply(
    reply: string,
    check: Pick<MemoryCheck, 'address' | 'size' | 'signed'>,
): number | string {
    const parts = reply.trim().split(/\s+/);
    if (parts[0] !== 'READ_CORE_RAM' || parts.length < 3) return `unexpected reply "${reply}"`;
    if (parts[2] === '-1') return `RetroArch couldn't read it: "${reply}"`;
    const bytes = parts.slice(2).map(b => Number.parseInt(b, 16));
    if (bytes.length !== check.size || bytes.some(b => Number.isNaN(b)))
        return `malformed reply "${reply}"`;
    const unsigned = bytes.reduceRight((value, b) => value * 256 + b, 0);
    const bits = check.size * 8;
    return check.signed && unsigned >= 2 ** (bits - 1) ? unsigned - 2 ** bits : unsigned;
}

/** The effects a run needs. */
export interface VerifyEffects {
    /** starts the game; resolves once it's running, with the emulator's pid when it started one */
    launch(spec: VerifySpec): Promise<{ pid?: number; stop(): void }>;
    /** a `gameslate drive` command's output */
    drive(spec: VerifySpec, args: string[]): Promise<string>;
    wait(ms: number): Promise<void>;
    /** the daemon's next full state for `game` */
    state(spec: VerifySpec): Promise<unknown>;
    /** a RetroArch network command's reply */
    command(spec: VerifySpec, line: string): Promise<string>;
    /** screenshots of the game and the UI; the files written */
    screenshots(spec: VerifySpec): Promise<string[]>;
}

export interface VerifyResult {
    ok: boolean;
    problems: string[];
    screenshots: string[];
    state: GameState | null;
}

async function memoryProblems(
    spec: VerifySpec,
    state: GameState,
    effects: VerifyEffects,
): Promise<string[]> {
    const out: string[] = [];
    for (const check of spec.memory) {
        const reply = await effects
            .command(spec, readCoreRamCommand(check))
            .catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
        const read = reply.startsWith('READ_CORE_RAM') ? valueFromReply(reply, check) : reply;
        const reported = state.counters?.[check.counter];
        const at = `0x${check.address.toString(16)}`;
        if (typeof read === 'string') out.push(`memory ${at}: ${read}`);
        else if (reported !== read)
            out.push(
                `memory ${at}: the emulator reads ${read}, the plugin reports ${check.counter} = ${String(reported)}`,
            );
    }
    return out;
}

/* What a step drives: the spec, its effects, and the emulator the run started. */
interface Driving {
    spec: VerifySpec;
    effects: VerifyEffects;
    pid: number;
}

/* A watched value (through `gameslate drive peek`) or the plugin's state (from the daemon). */
async function checkMatches(d: Driving, check: WaitCheck): Promise<boolean> {
    if ('state' in check) {
        const parsed = GameStateSchema.safeParse(await d.effects.state(d.spec));
        return parsed.success && stateMismatches(check.state, parsed.data).length === 0;
    }
    const out = await d.effects.drive(d.spec, ['peek', String(d.pid), check.peek]);
    const values: unknown = JSON.parse(out);
    return (
        typeof values === 'object' &&
        values !== null &&
        Reflect.get(values, check.peek) === check.equals
    );
}

const describeCheck = (check: WaitCheck): string =>
    'state' in check
        ? `the state ${JSON.stringify(check.state)}`
        : `${check.peek} = ${check.equals}`;

/* One step; a problem when it couldn't do what it says, or null. */
async function runStep(d: Driving, step: VerifyStep, frames: string[]): Promise<string | null> {
    if ('frame' in step) {
        await d.effects.drive(d.spec, ['frame', String(d.pid), step.frame]);
        frames.push(step.frame);
        return null;
    }
    if ('waitMs' in step) {
        await d.effects.wait(step.waitMs);
        return null;
    }
    if ('waitFor' in step) {
        let streak = 0;
        for (let waited = 0; waited <= step.timeoutMs; waited += step.everyMs) {
            streak = (await checkMatches(d, step.waitFor)) ? streak + 1 : 0;
            if (streak >= step.waitFor.times) return null;
            await d.effects.wait(step.everyMs);
        }
        return `waited ${step.timeoutMs} ms for ${describeCheck(step.waitFor)}`;
    }
    const keys = typeof step.press === 'string' ? [step.press] : step.press;
    let streak = 0;
    for (let i = 0; i < (step.until ? step.maxTries : 1); i++) {
        const key = keys[i % keys.length] ?? '';
        await d.effects.drive(d.spec, ['press', '--pid', String(d.pid), key, String(step.holdMs)]);
        if (!step.until) return null;
        await d.effects.wait(step.everyMs);
        streak = (await checkMatches(d, step.until)) ? streak + 1 : 0;
        if (streak >= step.until.times) return null;
    }
    return `pressed ${keys.join('/')} ${step.maxTries} times without ${step.until ? describeCheck(step.until) : ''}`;
}

/** Drives the game to its moment; the first problem stops it. */
async function runSteps(
    spec: VerifySpec,
    effects: VerifyEffects,
    pid: number | undefined,
): Promise<{ problem: string | null; frames: string[] }> {
    const frames: string[] = [];
    if (!spec.steps.length) return { problem: null, frames };
    if (pid === undefined) return { problem: 'steps need an emulator the run started', frames };
    for (const step of spec.steps) {
        const problem = await runStep({ spec, effects, pid }, step, frames).catch((e: unknown) =>
            e instanceof Error ? e.message : String(e),
        );
        if (problem) return { problem, frames };
    }
    return { problem: null, frames };
}

/** Runs one check: start the game, drive it to its moment, let it settle, compare, screenshot, stop. */
export async function runVerify(spec: VerifySpec, effects: VerifyEffects): Promise<VerifyResult> {
    const game = await effects.launch(spec);
    try {
        const driven = await runSteps(spec, effects, game.pid);
        if (driven.problem)
            return {
                ok: false,
                problems: [driven.problem],
                screenshots: driven.frames,
                state: null,
            };
        await effects.wait(spec.settleMs);
        const raw = await effects.state(spec).catch((e: unknown) => e);
        if (raw instanceof Error)
            return { ok: false, problems: [raw.message], screenshots: driven.frames, state: null };
        const parsed = GameStateSchema.safeParse(raw);
        if (!parsed.success)
            return {
                ok: false,
                problems: [`the daemon's state: ${parsed.error.message}`],
                screenshots: driven.frames,
                state: null,
            };
        const state = parsed.data;
        const problems = [
            ...stateMismatches(spec.expect, state),
            ...(await memoryProblems(spec, state, effects)),
        ];
        const screenshots = [...driven.frames, ...(await effects.screenshots(spec))];
        return { ok: problems.length === 0, problems, screenshots, state };
    } finally {
        game.stop();
    }
}
