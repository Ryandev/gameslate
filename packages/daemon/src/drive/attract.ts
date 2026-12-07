import { CPU_CORES, VIDEO_PLUGINS } from './bk2-settings.js';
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
/* BizHawk's PakType 1 is NO_PAK; a demo saves nothing */
const NO_PAK = 1;
const CONTROLLERS = 4;
/* the high-level RSP, as BizHawk's N64 movies default to */
const RSP_HLE = 0;

/*
 * The interpreter, because the dynarec sits at frame 0 on Windows 11 24H2; GLideN64, which
 * BizHawk 2.x has and which the TAS replays here ran on; the Expansion Pak in, because some games
 * (Donkey Kong 64) refuse to boot without it and the snapshots are 8 MiB of RDRAM either way.
 */
const SYNC_SETTINGS = {
    o: {
        $type: 'BizHawk.Emulation.Cores.Nintendo.N64.N64SyncSettings, BizHawk.Emulation.Cores',
        Core: CPU_CORES.interpreter,
        Rsp: RSP_HLE,
        VideoPlugin: VIDEO_PLUGINS.gliden64,
        DisableExpansionSlot: false,
        Controllers: Array.from({ length: CONTROLLERS }, (_, i) => ({
            PakType: NO_PAK,
            IsConnected: i === 0,
        })),
    },
};

/** `<frames>` on the command line: how long to leave the console alone. */
export function attractLength(arg: string): number {
    if (!/^[1-9]\d*$/.test(arg)) throw new Error(`"${arg}" isn't a number of frames`);
    return Number(arg);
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

/** The name in the ROM's header, for the movie's GameName. */
function romName(rom: Buffer): string {
    return rom
        .subarray(ROM_NAME_AT, ROM_NAME_AT + ROM_NAME_BYTES)
        .toString('latin1')
        .replace(/\0/g, '')
        .trim();
}

/**
 * A `.bk2` of `frames` frames with player 1's pad untouched, for the ROM, from power-on. The movie
 * names the ROM by its file's SHA1, as `drive tas` checks it; a byte-swapped dump's file isn't the
 * ROM BizHawk hashes, so only a big-endian `.z64` is taken.
 */
export function idleMovie(m: {
    frames: number;
    rom: Buffer;
    romSha1: string;
    bizhawkVersion: string;
}): Buffer {
    if (m.rom.length < ROM_NAME_AT + ROM_NAME_BYTES || m.rom.readUInt32BE(0) !== Z64_MAGIC)
        throw new Error(
            "the ROM isn't a big-endian .z64 (it doesn't start 80 37 12 40): convert it first",
        );
    const idle = inputLine({ x: 0, y: 0, buttons: new Set() });
    const log = ['[Input]', LOG_KEY, ...Array<string>(m.frames).fill(idle), '[/Input]', ''];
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
        ['SyncSettings.json', Buffer.from(JSON.stringify(SYNC_SETTINGS))],
        ['Input Log.txt', Buffer.from(log.join(CRLF))],
    ]);
}
