import { readZipEntries, readZipEntry, storedZip } from '../common/zip.js';
import type { Press, Quiet } from '../common/steps.js';
import { pressHold } from '../common/steps.js';
import type { PsxBiosRegion } from './psx-bios.js';

/*
 * BizHawk PlayStation movies (`.bk2`): Header.txt names the core (Octoshock, or Nymashock from
 * BizHawk 2.8), the disc by BizHawk's own disc hash (`SHA1 074DD6D9`, 8 hex digits however it's
 * labelled: psx-disc-hash.ts), and the BIOS it was made on (`PSX_Firmware_U <sha1>`). Each line
 * of `Input Log.txt` is one frame: `|console group|P1|P2…|`, each controller's group its analog
 * axes as numbers, then a character a button ('.' = up), in the LogKey's order. The two cores
 * name the pad's buttons differently ("P1 Cross" against "P1 X").
 */

export const PSX_CORES = ['Octoshock', 'Nymashock'] as const;
export type PsxCore = (typeof PSX_CORES)[number];
const isPsxCore = (s: string): s is PsxCore => PSX_CORES.some(c => c === s);

/** The PS1 pad's buttons, as presses and recipes name them. */
export const PSX_BUTTONS = [
    'Up',
    'Down',
    'Left',
    'Right',
    'Select',
    'Start',
    'Triangle',
    'Cross',
    'Square',
    'Circle',
    'L1',
    'L2',
    'R1',
    'R2',
] as const;
export type PsxButton = (typeof PSX_BUTTONS)[number];
export const isPsxButton = (s: string): s is PsxButton => PSX_BUTTONS.some(b => b === s);

/* each button's column in either core's log (Octoshock's first, then Nymashock's) */
const BUTTON_COLUMNS: Readonly<Record<PsxButton, readonly string[]>> = {
    Up: ['Up', 'D-Pad Up'],
    Down: ['Down', 'D-Pad Down'],
    Left: ['Left', 'D-Pad Left'],
    Right: ['Right', 'D-Pad Right'],
    Select: ['Select'],
    Start: ['Start'],
    Triangle: ['Triangle', '△'],
    Cross: ['Cross', 'X'],
    Square: ['Square', '□'],
    Circle: ['Circle', '○'],
    L1: ['L1'],
    L2: ['L2'],
    R1: ['R1'],
    R2: ['R2'],
};

/** The BIOS a movie names: its region and SHA-1. */
export interface MovieBios {
    region: PsxBiosRegion;
    sha1: string;
}

export interface PsxMovie {
    header: ReadonlyMap<string, string>;
    core: PsxCore;
    /** BizHawk's disc hash of the disc it was made on, upper case */
    discHash: string;
    /** the BIOS it was made on; undefined when its header names none */
    bios: MovieBios | undefined;
    /** input lines: frames */
    frames: number;
}

/** A `.bk2`'s Header.txt, key by key. */
export function readBk2Header(zip: Buffer): Map<string, string> {
    const header = new Map<string, string>();
    for (const line of readZipEntry(zip, 'Header.txt').toString('utf8').split(/\r?\n/)) {
        const space = line.indexOf(' ');
        if (space > 0) header.set(line.slice(0, space), line.slice(space + 1));
    }
    return header;
}

function movieBios(header: ReadonlyMap<string, string>): MovieBios | undefined {
    const named = [...header].flatMap(([key, value]): MovieBios[] => {
        const region = /^PSX_Firmware_(.)$/.exec(key)?.[1];
        return region === 'U' || region === 'J' || region === 'E'
            ? [{ region, sha1: value.trim().toLowerCase() }]
            : [];
    });
    if (named.length > 1)
        throw new Error(`the movie's header names ${named.length} BIOSes; a disc boots one`);
    const [bios] = named;
    if (bios && !/^[0-9a-f]{40}$/.test(bios.sha1))
        throw new Error(`the movie's BIOS hash "${bios.sha1}" isn't a SHA-1`);
    return bios;
}

/** A PlayStation `.bk2`: its core, the disc and BIOS it was made on, and how many frames it plays. */
export function readPsxBk2(zip: Buffer): PsxMovie {
    const header = readBk2Header(zip);
    const platform = header.get('Platform');
    if (platform !== 'PSX')
        throw new Error(`the movie is for ${platform ?? 'an unknown platform'}, not PSX`);
    const core = header.get('Core') ?? '';
    if (!isPsxCore(core))
        throw new Error(`the movie's core "${core}" isn't one of ${PSX_CORES.join(', ')}`);
    const discHash = (header.get('SHA1') ?? '').trim().toUpperCase();
    if (!/^[0-9A-F]{8}$/.test(discHash))
        throw new Error(
            `the movie's disc hash "${discHash}" isn't BizHawk's 8-digit PlayStation disc hash`,
        );
    const log = readZipEntry(zip, 'Input Log.txt').toString('utf8');
    const lines = log.split(/\r?\n/);
    playerOneColumns(lines);
    return {
        header,
        core,
        discHash,
        bios: movieBios(header),
        frames: lines.filter(l => l.startsWith('|')).length,
    };
}

/** The LogKey's groups (`#` starts one), each its column names. */
function logGroups(lines: readonly string[]): string[][] {
    const keyLine = lines.find(l => l.startsWith('LogKey:'));
    if (!keyLine) throw new Error('the input log has no LogKey line');
    const groups: string[][] = [];
    for (const column of keyLine
        .trimEnd()
        .replace(/^LogKey:/, '')
        .split('|')
        .filter(c => c !== '')) {
        if (column.startsWith('#') || groups.length === 0) groups.push([]);
        groups[groups.length - 1]?.push(column.replace(/^#/, ''));
    }
    return groups;
}

/** Player 1's group: where it sits on a line, and its columns' names without the `P1 `. */
export function playerOneColumns(lines: readonly string[]): { group: number; names: string[] } {
    const groups = logGroups(lines);
    const group = groups.findIndex(g => g.every(c => c.startsWith('P1 ')));
    const names = groups[group]?.map(c => c.slice('P1 '.length));
    if (group < 0 || !names)
        throw new Error('the input log has no player 1 controller (no "P1 …" group)');
    return { group, names };
}

/* a line's player 1 group: its axis fields and its button characters */
function splitGroup(group: string): { axes: string[]; buttons: string } {
    const fields = group.split(',');
    return { axes: fields.slice(0, -1), buttons: fields.at(-1) ?? '' };
}

/** Where each of the pad's buttons sits among player 1's button characters. */
function buttonIndex(names: readonly string[], axes: number, button: PsxButton): number {
    const buttonNames = names.slice(axes);
    const at = buttonNames.findIndex(n => BUTTON_COLUMNS[button].includes(n));
    if (at < 0) throw new Error(`the movie's input log has no P1 ${button} column`);
    return at;
}

const setChar = (s: string, at: number, c: string) => s.slice(0, at) + c + s.slice(at + 1);
/* BizHawk reads a button as held when its character isn't '.' (Bk2Controller.SetFromMnemonic) */
const HELD = 'P';

/**
 * A copy of the movie with player 1's buttons up over each quiet window (the axes left as the
 * movie has them: a digital pad's are fixed), then each press held on top of the movie's input
 * from its frame (input line n plays frame n+1, so a press's own snapshot is taken before it).
 * A press of a button the movie already holds on its frame or the one before is refused.
 */
export function pressedPsxMovie(
    zip: Buffer,
    presses: readonly Press<PsxButton>[],
    quiets: readonly Quiet[] = [],
): Buffer {
    const files = readZipEntries(zip);
    const log = files.get('Input Log.txt');
    if (!log) throw new Error('the movie has no Input Log.txt');
    const lines = log.toString('utf8').split(/(?<=\n)/);
    const { group, names } = playerOneColumns(lines);
    const frameLines = lines.flatMap((l, i) => (l.startsWith('|') ? [i] : []));
    /* the line of a frame, cut into its groups, with what ends it */
    const at = (frame: number, what: string) => {
        const index = frameLines[frame];
        const line = index === undefined ? undefined : lines[index];
        if (index === undefined || line === undefined)
            throw new Error(`${what} runs past the movie's ${frameLines.length} frames`);
        const end = /\r?\n$/.exec(line)?.[0] ?? '';
        const parts = line.slice(0, line.length - end.length).split('|');
        const p1 = splitGroup(parts[group + 1] ?? '');
        if (p1.buttons.length !== names.length - p1.axes.length)
            throw new Error(`input line ${frame} doesn't match the LogKey: ${line.trim()}`);
        const put = (buttons: string) => {
            parts[group + 1] = [...p1.axes, buttons].join(',');
            lines[index] = parts.join('|') + end;
        };
        return { p1, put };
    };
    for (const q of quiets)
        for (let f = q.frame; f <= q.through; f++) {
            const { p1, put } = at(f, `the quiet window ${q.frame}-${q.through}`);
            put('.'.repeat(p1.buttons.length));
        }
    for (const p of presses)
        for (const f of [p.frame - 1, p.frame]) {
            if (f < 0) continue;
            const { p1 } = at(f, `the press of ${p.button} at ${p.frame}`);
            if (p1.buttons[buttonIndex(names, p1.axes.length, p.button)] !== '.')
                throw new Error(
                    `the movie already holds ${p.button} at frame ${f}: a press of it at ${p.frame} would change nothing (quiet the frames before it, or press elsewhere)`,
                );
        }
    for (const p of presses)
        for (let f = p.frame; f < p.frame + pressHold(p); f++) {
            const { p1, put } = at(f, `the press of ${p.button} at ${p.frame}`);
            put(setChar(p1.buttons, buttonIndex(names, p1.axes.length, p.button), HELD));
        }
    files.set('Input Log.txt', Buffer.from(lines.join('')));
    return storedZip([...files]);
}
