import zlib from 'node:zlib';
import type { N64Button, N64Pad } from './bk2.js';
import { M64_BUTTON_BITS, type M64Movie, type M64Sample } from './m64.js';

/*
 * `.m64` → `.bk2`. A `.m64` holds one sample per controller read, a `.bk2` one input per frame,
 * so which frame gets which sample depends on when the game reads the pad. One BizHawk pass finds
 * out: before each frame it sets the next unread sample, and after it counts the reads the frame
 * made (`pollLua`); a frame that read nothing (a lag frame) leaves the sample for the next. The
 * frames it played, each with its sample, are the `.bk2`'s input log.
 */

const CRLF = '\r\n';

/* BizHawk 2.9.1's N64 log order and mnemonics (Super Smash Bros. 6069M's LogKey); the "A" columns
 * are old BizHawk's stick-as-button inputs, which a `.m64` never has */
export const LOG_BUTTONS: ReadonlyArray<{
    log: string;
    button: N64Button | null;
    mnemonic: string;
}> = [
    { log: 'A Up', button: null, mnemonic: 'U' },
    { log: 'A Down', button: null, mnemonic: 'D' },
    { log: 'A Left', button: null, mnemonic: 'L' },
    { log: 'A Right', button: null, mnemonic: 'R' },
    { log: 'DPad U', button: 'DPad U', mnemonic: 'U' },
    { log: 'DPad D', button: 'DPad D', mnemonic: 'D' },
    { log: 'DPad L', button: 'DPad L', mnemonic: 'L' },
    { log: 'DPad R', button: 'DPad R', mnemonic: 'R' },
    { log: 'Start', button: 'Start', mnemonic: 'S' },
    { log: 'Z', button: 'Z', mnemonic: 'Z' },
    { log: 'B', button: 'B', mnemonic: 'B' },
    { log: 'A', button: 'A', mnemonic: 'A' },
    { log: 'C Up', button: 'C Up', mnemonic: 'u' },
    { log: 'C Down', button: 'C Down', mnemonic: 'd' },
    { log: 'C Left', button: 'C Left', mnemonic: 'l' },
    { log: 'C Right', button: 'C Right', mnemonic: 'r' },
    { log: 'L', button: 'L', mnemonic: 'l' },
    { log: 'R', button: 'R', mnemonic: 'r' },
];
export const LOG_KEY = `LogKey:#Reset|Power|#P1 X Axis|P1 Y Axis|${LOG_BUTTONS.map(b => `P1 ${b.log}|`).join('')}`;
const AXIS_WIDTH = 5;

const NEUTRAL: N64Pad = { x: 0, y: 0, buttons: new Set() };

/** One input-log line: no reset, power (a `.m64` reset) or not, the stick, then each button's mnemonic or '.'. */
export function inputLine(pad: N64Pad, power = false): string {
    const axis = (v: number) => String(v).padStart(AXIS_WIDTH);
    const buttons = LOG_BUTTONS.map(b =>
        b.button && pad.buttons.has(b.button) ? b.mnemonic : '.',
    ).join('');
    return `|.${power ? 'P' : '.'}|${axis(pad.x)},${axis(pad.y)},${buttons}|`;
}

/** The samples as the BizHawk pass reads them: `<button bits> <x> <y>` a line, as in the `.m64`, or `R` for a reset. */
export function samplesText(samples: readonly M64Sample[]): string {
    return samples
        .map(s => {
            if (s === 'reset') return 'R\n';
            const bits = M64_BUTTON_BITS.reduce(
                (acc, b, bit) => (s.buttons.has(b) ? acc | (1 << bit) : acc),
                0,
            );
            return `${bits} ${s.x} ${s.y}\n`;
        })
        .join('');
}

/** What the pass did with one frame: the sample it set (from 0), and the reads the frame made or the reset it pressed. */
export interface PassFrame {
    sample: number;
    polls: number | 'reset';
}

/** The pass's `frames.txt`: `<sample> <polls>` or `<sample> R` a line, one per frame played. */
export function parsePassFrames(text: string): PassFrame[] {
    return text
        .split('\n')
        .filter(l => l.trim() !== '')
        .map((line, i) => {
            const m = /^(\d+) (\d+|R)$/.exec(line.trim());
            if (!m) throw new Error(`frames.txt line ${i + 1} isn't "<sample> <polls|R>": ${line}`);
            return { sample: Number(m[1]), polls: m[2] === 'R' ? 'reset' : Number(m[2]) };
        });
}

/* the samples a frame's reads take: one each from the one set, but never past a reset, which
 * the pass presses on a frame of its own, nor past the movie's end (as the pass's script does) */
function samplesRead(f: { sample: number; polls: number }, samples: readonly M64Sample[]): number {
    let read = 0;
    const left = samples.length - f.sample;
    while (read < f.polls && read < left && samples[f.sample + read] !== 'reset') read++;
    return read;
}

/* a frame waiting on a reset sample: mupen64-rr resets at the read that takes it, so the pass
 * plays the frames before that read (which read nothing) and replaces the reading one with the
 * power cycle */
function checkResetFrame(f: PassFrame, i: number): 'waited' | 'reset' {
    if (f.polls === 'reset') return 'reset';
    if (f.polls !== 0)
        throw new Error(
            `frame ${i} read the pad ${f.polls} times waiting on reset sample ${f.sample}`,
        );
    return 'waited';
}

/** How faithfully the frames replay the samples. */
export interface PassReport {
    frames: number;
    /** frames that read the pad more than once: the later reads got the first sample again */
    multiPollFrames: number;
    /** of those, frames whose extra reads were meant to get a different sample than they did */
    inexactFrames: number[];
    /** samples the pass played: all of them, or the run stopped early */
    samplesPlayed: number;
}

/**
 * Checks the pass consumed the samples in order, one per read, and reports where a frame's extra
 * reads were meant to see a different sample than the one BizHawk could give the whole frame.
 */
export function checkPass(frames: readonly PassFrame[], samples: readonly M64Sample[]): PassReport {
    const key = (s: M64Sample | undefined) => (s ? samplesText([s]) : 'none');
    let next = 0;
    let multiPollFrames = 0;
    const inexactFrames: number[] = [];
    frames.forEach((f, i) => {
        if (f.sample !== next)
            throw new Error(`frame ${i} set sample ${f.sample}, but sample ${next} was next`);
        if (samples[f.sample] === 'reset') {
            if (checkResetFrame(f, i) === 'reset') next++;
            return;
        }
        if (f.polls === 'reset')
            throw new Error(`frame ${i} pressed reset for sample ${f.sample}, which is a pad`);
        const read = samplesRead({ sample: f.sample, polls: f.polls }, samples);
        if (read > 1) {
            multiPollFrames++;
            const taken = samples.slice(f.sample, f.sample + read);
            if (taken.some(s => key(s) !== key(samples[f.sample]))) inexactFrames.push(i);
        }
        next += read;
    });
    return { frames: frames.length, multiPollFrames, inexactFrames, samplesPlayed: next };
}

/** The `.bk2`'s input log: each frame's sample, as BizHawk logs player 1 alone. */
export function inputLog(frames: readonly PassFrame[], samples: readonly M64Sample[]): string {
    const lines = frames.map((f, i) => {
        const sample = samples[f.sample];
        if (!sample) throw new Error(`frame ${i} names sample ${f.sample}, past the movie`);
        if (sample !== 'reset') return inputLine(sample);
        /* a frame waiting on the reset reads nothing: the pass holds the stick centred */
        return inputLine(NEUTRAL, f.polls === 'reset');
    });
    return ['[Input]', LOG_KEY, ...lines, '[/Input]', ''].join(CRLF);
}

/** Header.txt for a made movie: the BizHawk it is for, the ROM, the credits (a converted movie's original's). */
export function bk2Header(m: {
    movie: Pick<M64Movie, 'author' | 'rerecords'>;
    bizhawkVersion: string;
    romSha1: string;
    gameName: string;
}): string {
    return [
        'MovieVersion BizHawk v2.0',
        `Author ${m.movie.author || 'unknown'}`,
        `emuVersion Version ${m.bizhawkVersion}`,
        `OriginalEmuVersion Version ${m.bizhawkVersion}`,
        'Platform N64',
        `GameName ${m.gameName}`,
        `SHA1 ${m.romSha1.toUpperCase()}`,
        'Core Mupen64Plus',
        `rerecordCount ${m.movie.rerecords}`,
        '',
    ].join(CRLF);
}

const ZIP_VERSION = 20;
const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
/* 1980-01-01 00:00, the earliest DOS date: the converted movie's bytes don't depend on the clock */
const DOS_DATE = 0x21; /* (year - 1980) << 9 | month << 5 | day */

/** A zip of `files`, stored (not compressed), as BizHawk reads a `.bk2`. */
export function storedZip(files: ReadonlyArray<readonly [string, Buffer]>): Buffer {
    const parts: Buffer[] = [];
    const central: Buffer[] = [];
    let offset = 0;
    for (const [name, data] of files) {
        const nameBytes = Buffer.from(name);
        const crc = zlib.crc32(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(LOCAL_SIG, 0);
        local.writeUInt16LE(ZIP_VERSION, 4);
        local.writeUInt16LE(DOS_DATE, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBytes.length, 26);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(CENTRAL_SIG, 0);
        entry.writeUInt16LE(ZIP_VERSION, 4);
        entry.writeUInt16LE(ZIP_VERSION, 6);
        entry.writeUInt16LE(DOS_DATE, 14);
        entry.writeUInt32LE(crc, 16);
        entry.writeUInt32LE(data.length, 20);
        entry.writeUInt32LE(data.length, 24);
        entry.writeUInt16LE(nameBytes.length, 28);
        entry.writeUInt32LE(offset, 42);
        parts.push(local, nameBytes, data);
        central.push(entry, nameBytes);
        offset += local.length + nameBytes.length + data.length;
    }
    const directory = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(EOCD_SIG, 0);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, directory, end]);
}

/** The `.bk2`: header, input log, and a comment naming where it came from. */
export function m64ToBk2(m: {
    movie: M64Movie;
    frames: readonly PassFrame[];
    bizhawkVersion: string;
    romSha1: string;
    gameName: string;
    source: string;
}): Buffer {
    const comment = `converted from ${m.source} by gameslate drive m64: ${m.movie.description}`;
    return storedZip([
        ['Header.txt', Buffer.from(bk2Header(m))],
        ['Comments.txt', Buffer.from(`${comment}${CRLF}`)],
        ['Subtitles.txt', Buffer.from(CRLF)],
        ['Input Log.txt', Buffer.from(inputLog(m.frames, m.movie.samples))],
    ]);
}
