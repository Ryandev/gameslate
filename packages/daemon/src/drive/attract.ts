import { CPU_CORES, VIDEO_PLUGINS } from './bk2-settings.js';
import { bizhawkVersionFlag, parseWatch } from './bizhawk.js';
import { N64_BUTTONS, type N64Button } from './bk2.js';
import { LOG_KEY, bk2Header, inputLine, storedZip } from './m64-bk2.js';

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
    if (!/^[1-9]\d*$/.test(arg)) throw new Error(`"${arg}" isn't a number of frames`);
    const frames = Number(arg);
    if (frames > MAX_ATTRACT_FRAMES)
        throw new Error(`${frames} frames is past the ${MAX_ATTRACT_FRAMES} an attract run takes`);
    return frames;
}

/** The frames `--every <n>` snapshots: each multiple of n up to `length`, after `after` (a resumed run's start). */
export function everyFrames(length: number, every: string | undefined, after = 0): number[] {
    if (every === undefined) return [];
    if (!/^[1-9]\d*$/.test(every)) throw new Error(`--every ${every} isn't a number of frames`);
    const step = Number(every);
    const frames: number[] = [];
    for (let f = step; f <= length; f += step) if (f > after) frames.push(f);
    return frames;
}

/* frames a `--press` holds its button: long enough for a game that reads the pad every other frame */
export const PRESS_FRAMES = 4;

/** A button pressed from a frame on (`--press`). */
export interface Press {
    frame: number;
    button: N64Button;
}

const isButton = (name: string): name is N64Button => N64_BUTTONS.some(b => b === name);

/**
 * `--press 900:A,1500:Start`: buttons to press past a boot prompt that waits for one (a missing
 * save note). Each is held PRESS_FRAMES frames; everything else stays untouched.
 */
export function attractPresses(flag: string | undefined, length: number): Press[] {
    if (flag === undefined) return [];
    const presses = flag.split(',').map(spec => {
        const m = /^([1-9]\d*):(.+)$/.exec(spec);
        const button = m?.[2] ?? '';
        if (!m || !isButton(button))
            throw new Error(`--press ${spec} isn't <frame>:<button> (${N64_BUTTONS.join(', ')})`);
        const frame = Number(m[1]);
        if (frame + PRESS_FRAMES > length)
            throw new Error(`--press ${spec} runs past the movie's ${length} frames`);
        return { frame, button };
    });
    /* a second press inside the first's hold, or right after it, merges into one long press */
    for (const p of presses)
        for (const q of presses)
            if (p !== q && p.button === q.button && Math.abs(p.frame - q.frame) < PRESS_FRAMES + 1)
                throw new Error(
                    `--press ${p.button} at ${p.frame} and ${q.frame}: a button's presses need ${PRESS_FRAMES + 1} frames between them`,
                );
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
}): Buffer {
    if (m.rom.length < ROM_NAME_AT + ROM_NAME_BYTES || m.rom.readUInt32BE(0) !== Z64_MAGIC)
        throw new Error(
            "the ROM isn't a big-endian .z64 (it doesn't start 80 37 12 40): convert it first",
        );
    const held = Array.from({ length: m.frames }, () => new Set<N64Button>());
    for (const p of m.presses ?? [])
        for (let f = p.frame; f < p.frame + PRESS_FRAMES; f++) held[f]?.add(p.button);
    const lines = held.map(buttons => inputLine({ x: 0, y: 0, buttons }));
    const log = ['[Input]', LOG_KEY, ...lines, '[/Input]', ''];
    return storedZip([
        [
            'Header.txt',
            Buffer.from(
                bk2Header({
                    movie: { author: 'gameslate drive attract', rerecords: 0 },
                    bizhawkVersion: m.bizhawkVersion,
                    romSha1: m.romSha1,
                    gameName: romName(m.rom),
                }),
            ),
        ],
        ['Comments.txt', Buffer.from(`power on and send nothing: the attract demos${CRLF}`)],
        ['Subtitles.txt', Buffer.from(CRLF)],
        ['SyncSettings.json', Buffer.from(JSON.stringify(syncSettings(m.pak ?? PAKS.none)))],
        ['Input Log.txt', Buffer.from(log.join(CRLF))],
    ]);
}

/** The flags `drive attract` takes: its own, and the BizHawk run's (`tasInBizhawk`). */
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
]);

/** The movie and snapshot frames `drive attract <rom> <length>` asks for, from its flags. */
export function attractMovie(run: {
    length: string;
    rom: Buffer;
    romSha1: string;
    flags: ReadonlyMap<string, string>;
    /** the frame a resumed run starts from */
    after: number | undefined;
}): { movieFile: Buffer; targets: number[] } {
    const { flags } = run;
    for (const name of flags.keys())
        if (!ATTRACT_FLAGS.has(name))
            throw new Error(`attract doesn't take --${name} (${[...ATTRACT_FLAGS].join(', ')})`);
    const frames = attractLength(run.length);
    const targets = everyFrames(frames, flags.get('every'), run.after);
    const watches = (flags.get('watch') ?? '')
        .split(',')
        .filter(w => w !== '')
        .map(parseWatch);
    if (targets.length === 0 && watches.length === 0)
        throw new Error(
            'attract would snapshot nothing: it needs --every <n> with a frame inside the run (and past --resume), or a --watch',
        );
    const movieFile = idleMovie({
        frames,
        rom: run.rom,
        romSha1: run.romSha1,
        bizhawkVersion: bizhawkVersionFlag(flags.get('bizhawk')) ?? ATTRACT_BIZHAWK,
        pak: attractPak(flags.get('pak')),
        presses: attractPresses(flags.get('press'), frames),
    });
    return { movieFile, targets };
}
