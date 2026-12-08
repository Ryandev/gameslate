import zlib from 'node:zlib';

/*
 * BizHawk movies (`.bk2`, TASVideos' format for N64 runs): a zip holding `Header.txt` and an
 * `Input Log.txt` of one line per frame (one VI), each `|` group a controller.
 * N64 lines read `|r.|    0,    0,..................|`: reset and power, then the stick (X and Y, in the LogKey's order),
 * then one character per button in the order the log's `LogKey` names them ('.' = up).
 */

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const EOCD_MIN_BYTES = 22;
const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const METHOD_STORED = 0;
const METHOD_DEFLATED = 8;

interface ZipFile {
    method: number;
    data: Buffer;
}

/** The zip's files, by name, in the order its directory lists them, still packed (no zip64: a movie is small). */
function zipDirectory(zip: Buffer): Map<string, ZipFile> {
    let eocd = -1;
    for (let at = zip.length - EOCD_MIN_BYTES; at >= 0; at--) {
        if (zip.readUInt32LE(at) === EOCD_SIG) {
            eocd = at;
            break;
        }
    }
    if (eocd < 0) throw new Error('not a zip (no end of central directory)');
    const count = zip.readUInt16LE(eocd + 10);
    const files = new Map<string, ZipFile>();
    let at = zip.readUInt32LE(eocd + 16);
    for (let i = 0; i < count; i++) {
        if (zip.readUInt32LE(at) !== CENTRAL_SIG)
            throw new Error('zip central directory is corrupt');
        const method = zip.readUInt16LE(at + 10);
        const compressed = zip.readUInt32LE(at + 20);
        const nameBytes = zip.readUInt16LE(at + 28);
        const extraBytes = zip.readUInt16LE(at + 30);
        const commentBytes = zip.readUInt16LE(at + 32);
        const local = zip.readUInt32LE(at + 42);
        const name = zip.toString(
            'utf8',
            at + CENTRAL_HEADER_BYTES,
            at + CENTRAL_HEADER_BYTES + nameBytes,
        );
        at += CENTRAL_HEADER_BYTES + nameBytes + extraBytes + commentBytes;
        if (files.has(name)) throw new Error(`the zip lists ${name} twice`);
        if (zip.readUInt32LE(local) !== LOCAL_SIG) throw new Error(`zip entry ${name} is corrupt`);
        const start =
            local +
            LOCAL_HEADER_BYTES +
            zip.readUInt16LE(local + 26) +
            zip.readUInt16LE(local + 28);
        files.set(name, { method, data: zip.subarray(start, start + compressed) });
    }
    return files;
}

function unpack(name: string, file: ZipFile): Buffer {
    if (file.method === METHOD_STORED) return Buffer.from(file.data);
    if (file.method === METHOD_DEFLATED) return zlib.inflateRawSync(file.data);
    throw new Error(`zip entry ${name} uses compression method ${file.method}`);
}

/** Every file of a zip, by name, in the order its directory lists them. */
export function readZipEntries(zip: Buffer): Map<string, Buffer> {
    return new Map([...zipDirectory(zip)].map(([name, file]) => [name, unpack(name, file)]));
}

/** One file of a zip, or undefined when it has none: only that file is unpacked. */
export function findZipEntry(zip: Buffer, name: string): Buffer | undefined {
    const file = zipDirectory(zip).get(name);
    return file && unpack(name, file);
}

/** One file of a zip, by name. */
export function readZipEntry(zip: Buffer, name: string): Buffer {
    const entry = findZipEntry(zip, name);
    if (!entry) throw new Error(`the zip has no ${name}`);
    return entry;
}

export const N64_BUTTONS = [
    'A',
    'B',
    'Z',
    'Start',
    'L',
    'R',
    'DPad U',
    'DPad D',
    'DPad L',
    'DPad R',
    'C Up',
    'C Down',
    'C Left',
    'C Right',
] as const;
export type N64Button = (typeof N64_BUTTONS)[number];

/** An N64 controller in one frame: the stick as the console reads it (-128..127, up is +y). */
export interface N64Pad {
    x: number;
    y: number;
    buttons: ReadonlySet<N64Button>;
}

export interface MovieFrame {
    /** soft reset (the console's reset button) before this frame */
    reset: boolean;
    pad: N64Pad;
}

export interface N64InputLog {
    frames: MovieFrame[];
    /** frames where a controller other than player 1's is used (stick off centre or a button) */
    otherPlayerFrames: number;
    /** frames that cycle the power (a converted `.m64`'s reset, m64-bk2.ts) */
    powerFrames: number;
}

export interface Bk2Movie extends N64InputLog {
    header: ReadonlyMap<string, string>;
}

/* a controller group with the stick centred and nothing pressed: `    0,    0,......` */
const IDLE_PAD = /^\s*0,\s*0,\.*$/;

function isN64Button(name: string): name is N64Button {
    return N64_BUTTONS.some(b => b === name);
}

/*
 * Old BizHawk (1.x) N64 movies also have "A Up/Down/Left/Right": the stick pushed fully that
 * way, overriding the axis (N64Input.cs of 2014: ±127; Left and Up win).
 */
const STICK_BUTTON_EXTENT = 127;

function stickAxis(held: ReadonlySet<string>, axis: 'x' | 'y', value: string | undefined): number {
    if (axis === 'x') {
        if (held.has('A Left')) return -STICK_BUTTON_EXTENT;
        if (held.has('A Right')) return STICK_BUTTON_EXTENT;
    } else {
        if (held.has('A Up')) return STICK_BUTTON_EXTENT;
        if (held.has('A Down')) return -STICK_BUTTON_EXTENT;
    }
    return Number(value);
}

/** The columns of an input line, from the log's `LogKey:#Reset|Power|#P1 X Axis|…|` line. */
function logColumns(logKey: string): string[] {
    return logKey
        .replace(/^LogKey:/, '')
        .split('|')
        .filter(c => c.length > 0)
        .map(c => c.replace(/^#/, ''));
}

/** Where player 1's stick fields and buttons sit in an N64 log's lines, by its LogKey. */
export function readN64LogKey(lines: readonly string[]): {
    xField: number;
    yField: number;
    buttonNames: string[];
} {
    const keyLine = lines.find(l => l.startsWith('LogKey:'));
    if (!keyLine) throw new Error('the input log has no LogKey line');
    const columns = logColumns(keyLine);
    /* BizHawk 2.10+ logs `P1 Y Axis` before `P1 X Axis`; the fields follow the LogKey either way */
    const axes = columns.slice(2, 4);
    const xField = axes.indexOf('P1 X Axis');
    const yField = axes.indexOf('P1 Y Axis');
    if (columns[0] !== 'Reset' || columns[1] !== 'Power' || xField < 0 || yField < 0) {
        throw new Error(
            `not an N64 player-1 input log (columns ${columns.slice(0, 4).join(', ')})`,
        );
    }
    const buttonNames = columns
        .slice(4)
        .filter(c => c.startsWith('P1 '))
        .map(c => c.replace(/^P1 /, ''));
    return { xField, yField, buttonNames };
}

/**
 * Frames of player 1's N64 controller from a BizHawk `Input Log.txt`. Other controllers' groups
 * follow player 1's on each line (DK64's 7165S has P2 connected); they are counted, not read.
 */
export function parseN64InputLog(log: string): N64InputLog {
    const lines = log.split(/\r?\n/);
    const { xField, yField, buttonNames } = readN64LogKey(lines);
    const frames: MovieFrame[] = [];
    let otherPlayerFrames = 0;
    let powerFrames = 0;
    for (const line of lines) {
        if (!line.startsWith('|')) continue;
        const [, system = '', p1 = '', ...others] = line.split('|');
        if (others.some(group => group.length > 0 && !IDLE_PAD.test(group))) otherPlayerFrames++;
        if ((system[1] ?? '.') !== '.') powerFrames++;
        const fields = p1.split(',');
        const flags = fields[2] ?? '';
        if (fields.length !== 3 || flags.length !== buttonNames.length) {
            throw new Error(`input line ${frames.length} doesn't match the LogKey: ${line}`);
        }
        const buttons = new Set<N64Button>();
        const held = new Set<string>();
        buttonNames.forEach((name, i) => {
            if (flags[i] === '.') return;
            held.add(name);
            if (isN64Button(name)) buttons.add(name);
        });
        frames.push({
            reset: system[0] !== '.',
            pad: {
                x: stickAxis(held, 'x', fields[xField]),
                y: stickAxis(held, 'y', fields[yField]),
                buttons,
            },
        });
    }
    return { frames, otherPlayerFrames, powerFrames };
}

/** A `.bk2`: its header (`SHA1`, `Core`, `GameName` …) and player 1's frames. */
export function readBk2(zip: Buffer): Bk2Movie {
    const header = new Map<string, string>();
    for (const line of readZipEntry(zip, 'Header.txt').toString('utf8').split(/\r?\n/)) {
        const space = line.indexOf(' ');
        if (space > 0) header.set(line.slice(0, space), line.slice(space + 1));
    }
    if (header.get('Platform') !== 'N64') {
        throw new Error(
            `the movie is for ${header.get('Platform') ?? 'an unknown platform'}, not N64`,
        );
    }
    return { header, ...parseN64InputLog(readZipEntry(zip, 'Input Log.txt').toString('utf8')) };
}
