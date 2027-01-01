export { PRESS_FRAMES } from './boot-steps.js';
import { CPU_CORES, VIDEO_PLUGINS } from './bk2-settings.js';
import { bizhawkVersionFlag, parseWatch } from './bizhawk.js';
import {
    PAD_INPUTS,
    heldToPad,
    isPadInput,
    parseStepsFile,
    parseStepsFlag,
    stepsToPresses,
    PRESS_FRAMES,
    pressHold,
    type PadInput,
    type Press,
} from './boot-steps.js';
import { LOG_KEY, bk2Header, inputLine, storedZip } from './m64-bk2.js';
import { saveOrder, saveToSaveRam, type SaveKind } from './n64-saveram.js';
import { guard } from '@mabelguide/sdk';

/*
 * `drive attract`: a movie that powers the console on and touches nothing, so the game plays
 * its own attract demos, replayed in BizHawk like any TAS (`drive tas --emulator bizhawk`). It
 * stands in for the gaming PC's attract-demo check when the PC is off (docs/emulator-driving.md).
 */

/** The BizHawk an attract run uses unless told otherwise: the one most TAS replays proved on. */
export const ATTRACT_BIZHAWK = '2.9.1';

const CRLF = '\r\n';
const Z64_MAGIC = 0x80371240;
const ROM_NAME_AT = 0x20;
const ROM_NAME_BYTES = 20;
/*
 * Player 1's pak, as BizHawk's PakType numbers them. None unless asked: a demo saves nothing, but
 * a game that wants a Controller Pak (Castlevania: Legacy of Darkness) stops at "Controller Pak
 * not inserted" until a button is pressed, so `--pak memory` gives it an empty one.
 */
export const PAKS = { none: 1, memory: 2, rumble: 3 } as const;
export type PakType = (typeof PAKS)[keyof typeof PAKS];
const CONTROLLERS = 4;
/* the high-level RSP, as BizHawk's N64 movies default to */
const RSP_HLE = 0;

/*
 * The interpreter, because the dynarec sits at frame 0 on Windows 11 24H2; GLideN64, which
 * BizHawk 2.x has and which the TAS replays here ran on; the Expansion Pak in, because some games
 * (Donkey Kong 64) refuse to boot without it and the snapshots are 8 MiB of RDRAM either way.
 */
const syncSettings = (pak: PakType) => ({
    o: {
        $type: 'BizHawk.Emulation.Cores.Nintendo.N64.N64SyncSettings, BizHawk.Emulation.Cores',
        Core: CPU_CORES.interpreter,
        Rsp: RSP_HLE,
        VideoPlugin: VIDEO_PLUGINS.gliden64,
        DisableExpansionSlot: false,
        Controllers: Array.from({ length: CONTROLLERS }, (_, i) => ({
            PakType: i === 0 ? pak : PAKS.none,
            IsConnected: i === 0,
        })),
    },
});

/** `--pak <none|memory|rumble>`: player 1's pak. */
export function attractPak(flag: string | undefined): PakType {
    if (flag === undefined) return PAKS.none;
    if (flag === 'none' || flag === 'memory' || flag === 'rumble') return PAKS[flag];
    throw new Error(`--pak ${flag}: none, memory or rumble`);
}

/* frames: an hour at 60 fps, past any attract loop, and the movie's input log stays a few MiB */
export const MAX_ATTRACT_FRAMES = 216_000;

/** `<frames>` on the command line: how long to leave the console alone. */
export function attractLength(arg: string): number {
    guard(/^[1-9]\d*$/.test(arg), `"${arg}" isn't a number of frames`);
    const frames = Number(arg);
    guard(
        !(frames > MAX_ATTRACT_FRAMES),
        `${frames} frames is past the ${MAX_ATTRACT_FRAMES} an attract run takes`,
    );
    return frames;
}

/** The frames `--every <n>` snapshots: each multiple of n up to `length`, after `after` (a resumed run's start). */
export function everyFrames(length: number, every: string | undefined, after = 0): number[] {
    if (every === undefined) return [];
    guard(/^[1-9]\d*$/.test(every), `--every ${every} isn't a number of frames`);
    const step = Number(every);
    const frames: number[] = [];
    for (let f = step; f <= length; f += step) if (f > after) frames.push(f);
    return frames;
}

/**
 * `--press 900:A,1500:Start:30`: buttons to press past a boot prompt that waits for one (a missing
 * save note). Each is held PRESS_FRAMES frames, or the frames given after it; everything else
 * stays untouched.
 */
export function attractPresses(flag: string | undefined, length: number): Press[] {
    if (flag === undefined) return [];
    const presses = flag.split(',').map(spec => {
        const m = /^([1-9]\d*):([^:]+)(?::([1-9]\d*))?$/.exec(spec);
        const button = m?.[2] ?? '';
        guard(
            m && isPadInput(button),
            `--press ${spec} isn't <frame>:<button>[:<frames held>] (${PAD_INPUTS.join(', ')})`,
        );
        const press: Press = {
            frame: Number(m[1]),
            button,
            ...(m[3] === undefined ? {} : { hold: Number(m[3]) }),
        };
        guard(
            !(press.frame + pressHold(press) > length),
            `--press ${spec} runs past the movie's ${length} frames`,
        );
        return press;
    });
    checkPressSpacing(presses, '--press');
    return presses;
}

const OPPOSITE: Readonly<Record<string, string>> = {
    'Stick Up': 'Stick Down',
    'Stick Down': 'Stick Up',
    'Stick Left': 'Stick Right',
    'Stick Right': 'Stick Left',
};
const overlap = (p: Press, q: Press) =>
    p.frame < q.frame + pressHold(q) && q.frame < p.frame + pressHold(p);

/*
 * A second press inside the first's hold, or right after it, merges into one long press; and
 * opposite stick pushes at once would cancel in an idle movie but not on top of a TAS.
 */
function checkPressSpacing(presses: readonly Press[], source: string): void {
    for (const p of presses)
        for (const q of presses) {
            guard(
                OPPOSITE[p.button] !== q.button || !overlap(p, q),
                `${source} ${p.button} at ${p.frame} and ${q.button} at ${q.frame} push the stick both ways at once`,
            );
            if (p !== q && p.button === q.button && p.frame <= q.frame)
                guard(
                    q.frame - p.frame >= pressHold(p) + 1,
                    () =>
                        `${source} ${p.button} at ${p.frame} and ${q.frame}: a button's presses need ${pressHold(p) + 1} frames between them`,
                );
        }
}

/* the recipe's steps, from the flag or from the file; undefined when neither is given */
function stepsOf(
    flags: { steps?: string; stepsFile?: string },
    read: (file: string) => Buffer,
): ReturnType<typeof parseStepsFlag> | undefined {
    if (flags.steps !== undefined) return parseStepsFlag(flags.steps);
    if (flags.stepsFile === undefined) return undefined;
    return parseStepsFile(read(flags.stepsFile).toString('utf8'), flags.stepsFile);
}

/**
 * The presses of a boot recipe (`--steps`, or `--steps-file` read by `read`), each held
 * PRESS_FRAMES frames, starting at frame `at` (0: power-on), refused when it runs past the
 * movie's `length` frames.
 */
export function recipePresses(
    flags: { steps?: string; stepsFile?: string },
    length: number,
    read: (file: string) => Buffer,
    at = 0,
): Press[] {
    guard(
        flags.steps === undefined || flags.stepsFile === undefined,
        '--steps or --steps-file, not both',
    );
    const steps = stepsOf(flags, read);
    if (!steps) return [];
    const recipe = stepsToPresses(steps, PRESS_FRAMES);
    const presses = recipe.presses.map(p => ({ ...p, frame: p.frame + at }));
    const endFrame = recipe.endFrame + at;
    guard(
        !(endFrame > length),
        `the recipe runs to frame ${endFrame}, past the movie's ${length} frames`,
    );
    checkPressSpacing(presses, 'the recipe presses');
    return presses;
}

/** The name in the ROM's header, for the movie's GameName: blank for a header without one (homebrew), which BizHawk takes. */
function romName(rom: Buffer): string {
    return rom
        .subarray(ROM_NAME_AT, ROM_NAME_AT + ROM_NAME_BYTES)
        .toString('latin1')
        .replace(/\0/g, '')
        .trim();
}

/**
 * A `.bk2` of `frames` frames with player 1's pad untouched but for `presses`, for the ROM, from power-on. The movie
 * names the ROM by its file's SHA1, as `drive tas` checks it; a byte-swapped dump's file isn't the
 * ROM BizHawk hashes, so only a big-endian `.z64` is taken.
 */
export function idleMovie(m: {
    frames: number;
    rom: Buffer;
    romSha1: string;
    bizhawkVersion: string;
    /** player 1's pak; none unless given */
    pak?: PakType;
    presses?: readonly Press[];
    /** the core's save RAM to start from (n64-saveram.ts); none: power-on's blank one */
    saveRam?: Buffer;
}): Buffer {
    guard(
        m.rom.length >= ROM_NAME_AT + ROM_NAME_BYTES && m.rom.readUInt32BE(0) === Z64_MAGIC,
        "the ROM isn't a big-endian .z64 (it doesn't start 80 37 12 40): convert it first",
    );
    const held = Array.from({ length: m.frames }, () => new Set<PadInput>());
    for (const p of m.presses ?? [])
        for (let f = p.frame; f < p.frame + pressHold(p); f++) held[f]?.add(p.button);
    const lines = held.map(h => inputLine(heldToPad(h)));
    const log = ['[Input]', LOG_KEY, ...lines, '[/Input]', ''];
    const header = bk2Header({
        movie: { author: 'mabel drive attract', rerecords: 0 },
        bizhawkVersion: m.bizhawkVersion,
        romSha1: m.romSha1,
        gameName: romName(m.rom),
    });
    /* BizHawk 2.x hands a movie's MovieSaveRam to the core before its first frame (ProcessSram) */
    const fromSave = m.saveRam ? `StartsFromSaveRam True${CRLF}` : '';
    const comment = m.saveRam
        ? 'power on from a save and follow the boot recipe blind'
        : 'power on and send nothing: the attract demos';
    const files: Array<[string, Buffer]> = [
        ['Header.txt', Buffer.from(header + fromSave)],
        ['Comments.txt', Buffer.from(`${comment}${CRLF}`)],
        ['Subtitles.txt', Buffer.from(CRLF)],
        ['SyncSettings.json', Buffer.from(JSON.stringify(syncSettings(m.pak ?? PAKS.none)))],
        ['Input Log.txt', Buffer.from(log.join(CRLF))],
    ];
    if (m.saveRam) files.push(['MovieSaveRam.bin', m.saveRam]);
    return storedZip(files);
}

/**
 * Player 1's pak for a run from a save: a pak save goes in a Controller Pak, so `--pak` defaults
 * to memory and can't name another; a whole .SaveRAM names its pak, since the file can't say
 * whether the run that wrote it had one; any other save gets the pak `--pak` asks for, but not an
 * empty memory pak, because the core formats that and the converted save RAM carries it blank.
 */
export function savePak(kind: SaveKind, flag: string | undefined): PakType {
    guard(
        kind !== 'saveram' || flag !== undefined,
        '--save <file>.SaveRAM needs --pak: the one the run that wrote it had (none, memory or rumble)',
    );
    if (kind === 'pak' || kind === 'paks') {
        guard(
            flag === undefined || flag === 'memory',
            `--pak ${flag}: the save is a Controller Pak, so the pak is memory`,
        );
        return PAKS.memory;
    }
    guard(
        kind === 'saveram' || flag !== 'memory',
        "--pak memory: the save fills no Controller Pak, and an empty one can't be made beside it",
    );
    return attractPak(flag);
}

/** The flags `drive attract` takes: its own, the BizHawk run's (`tasInBizhawk`) and RetroArch's (`tasInRetroArch`). */
const ATTRACT_FLAGS = new Set([
    'every',
    'watch',
    'pak',
    'press',
    'bizhawk',
    'resume',
    'collect',
    'video',
    'cpu',
    'save',
    'save-order',
    'steps',
    'steps-file',
    'retroarch',
    'core',
    'options',
    'port',
    'poke',
    'poke-file',
]);

/* the RetroArch run's own flags, beside --retroarch */
const RETROARCH_FLAGS = ['core', 'options', 'port'];

/* the BizHawk run's flags, and why a RetroArch run can't take each */
const BIZHAWK_ONLY: Readonly<Record<string, string>> = {
    watch: 'the RetroArch replay snapshots only at set frames: use --every',
    bizhawk: 'it picks the BizHawk to run',
    resume: 'a RetroArch run starts from its nearest snapshot by itself: run it again with the same flags',
    collect: 'a RetroArch run is watched to its end, so there is no run to collect',
    video: 'the RetroArch run draws with angrylion (n64-cores.ts), so the screen is in RDRAM',
    cpu: "the core's CPU is one of its options: give it in --options",
    save: "a save isn't written into RetroArch's .srm yet: run it in BizHawk",
    'save-order': "a save isn't written into RetroArch's .srm yet: run it in BizHawk",
    poke: "pokes are written by the BizHawk run's script",
    'poke-file': "pokes are written by the BizHawk run's script",
};

/** Where an attract run plays: BizHawk, or the RetroArch at `retroarch` with the core library `core`. */
export type AttractEmulator =
    { emulator: 'bizhawk' } | { emulator: 'retroarch'; retroarch: string; core: string };

/**
 * BizHawk unless `--retroarch <exe>` (with `--core`), for a game BizHawk can't boot (Pokémon
 * Puzzle League waits on a video BizHawk 2.9.1 never plays). Each emulator's own flags are
 * refused on the other's run, saying why.
 */
export function attractEmulator(flags: ReadonlyMap<string, string>): AttractEmulator {
    const retroarch = flags.get('retroarch');
    if (retroarch === undefined) {
        for (const name of RETROARCH_FLAGS)
            guard(!flags.has(name), `--${name} needs --retroarch <exe>`);
        return { emulator: 'bizhawk' };
    }
    for (const [name, why] of Object.entries(BIZHAWK_ONLY))
        guard(!flags.has(name), `--${name} isn't for a --retroarch run: ${why}`);
    const core = flags.get('core');
    guard(
        core !== undefined,
        '--retroarch needs --core <…_libretro.so> (mupen64plus_next or parallel_n64)',
    );
    return { emulator: 'retroarch', retroarch, core };
}

/**
 * The movie, snapshot frames and emulator `drive attract <rom> <length>` asks for, from its
 * flags. A RetroArch run replays the same movie a BizHawk one would, so `drive tas --retroarch`
 * with that `.bk2` files into the same snapshots.
 */
export function attractMovie(run: {
    length: string;
    rom: Buffer;
    romSha1: string;
    flags: ReadonlyMap<string, string>;
    /** the frame a resumed run starts from */
    after: number | undefined;
    /** reads `--save` and `--steps-file` */
    read: (file: string) => Buffer;
}): { movieFile: Buffer; targets: number[]; presses: Press[]; emulator: AttractEmulator } {
    const { flags } = run;
    for (const name of flags.keys())
        guard(
            ATTRACT_FLAGS.has(name),
            `attract doesn't take --${name} (${[...ATTRACT_FLAGS].join(', ')})`,
        );
    const emulator = attractEmulator(flags);
    const frames = attractLength(run.length);
    const targets = everyFrames(frames, flags.get('every'), run.after);
    const watches = (flags.get('watch') ?? '')
        .split(',')
        .filter(w => w !== '')
        .map(parseWatch);
    /* a poke brings its own snapshots (poke.ts) */
    const pokes = flags.has('poke') || flags.has('poke-file');
    guard(
        targets.length !== 0 || watches.length !== 0 || pokes,
        'attract would snapshot nothing: it needs --every <n> with a frame inside the run (and past --resume), a --watch or a --poke',
    );
    const presses = runPresses(flags, frames, run.read);
    const save = runSave(flags, run.read);
    const movieFile = idleMovie({
        frames,
        rom: run.rom,
        romSha1: run.romSha1,
        bizhawkVersion: bizhawkVersionFlag(flags.get('bizhawk')) ?? ATTRACT_BIZHAWK,
        pak: save ? savePak(save.kind, flags.get('pak')) : attractPak(flags.get('pak')),
        presses,
        saveRam: save?.saveRam,
    });
    return { movieFile, targets, presses, emulator };
}

/** `--press`, or a boot recipe from frame `at`: one way of pressing a run takes. */
export function runPresses(
    flags: ReadonlyMap<string, string>,
    frames: number,
    read: (file: string) => Buffer,
    at = 0,
): Press[] {
    const steps = flags.get('steps');
    const stepsFile = flags.get('steps-file');
    guard(
        !flags.has('press') || (steps === undefined && stepsFile === undefined),
        '--press or a recipe (--steps, --steps-file), not both',
    );
    if (flags.has('press')) return attractPresses(flags.get('press'), frames);
    return recipePresses({ steps, stepsFile }, frames, read, at);
}

/* `--save <file>` as the core's save RAM; `--save-order` only beside it */
function runSave(
    flags: ReadonlyMap<string, string>,
    read: (file: string) => Buffer,
): { saveRam: Buffer; kind: SaveKind } | undefined {
    const file = flags.get('save');
    const order = saveOrder(flags.get('save-order'));
    if (file === undefined) {
        guard(order === undefined, '--save-order needs a --save');
        return undefined;
    }
    return saveToSaveRam({ name: file, bytes: read(file) }, order);
}
