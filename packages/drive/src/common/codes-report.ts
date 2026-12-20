import type { Cheat, CodeTarget } from './cheats.js';
import { hexAddress, RAM_BASE, typeName, valueAt, type Snapshot } from './find.js';
import { atFrames as atFramesOf, snapshotsAt } from './snapshot-series.js';
import { guard } from '@gameslate/sdk';

/* `gameslate drive codes`: each RAM value a cheat list names, read at every snapshot of a series,
 * whichever console made them (each console reads its own lists: n64/codes-run.ts, psx/psx-codes.ts) */

function describeUse(t: Exclude<CodeTarget, { kind: 'lead' }>, value: string): string {
    switch (t.kind) {
        case 'condition':
            return `if ${t.compare} ${value}`;
        case 'step':
            return `${t.by === 'add' ? 'adds' : 'subtracts'} ${value}`;
        case 'button-write':
            return `on button, writes ${value}`;
        case 'write':
            return `writes ${value}`;
    }
}

export function describeTarget(t: CodeTarget): string {
    if (t.kind === 'lead') {
        switch (t.read) {
            case 'flag':
                return `flag ${hexAddress(t.address)} bit ${t.bit}`;
            case 'float':
                return `f32 ${hexAddress(t.address)}`;
            case 'int':
                return `${typeName(t.width, t.signed ? 'signed' : 'unsigned')} ${hexAddress(t.address)}${t.untyped ? ' (type not stated: read as u32)' : ''}`;
        }
    }
    const listed =
        t.listed === undefined ? '' : `, listed as ${t.listed.toString(16).toUpperCase()}`;
    const value = t.value === null ? '?' : `${t.value}${listed}`;
    const what = describeUse(t, value);
    return `${typeName(t.width, 'unsigned')} ${hexAddress(t.address)} (${what})`;
}

const FLOAT_DIGITS = 6;

/* a float as printed: changes are counted on the exact value, so a slow drift still counts */
function shown(t: CodeTarget, value: number): number {
    return t.kind === 'lead' && t.read === 'float'
        ? Number(value.toPrecision(FLOAT_DIGITS))
        : value;
}

function checkInRam(t: CodeTarget, ramBytes: number, pastRam: string): void {
    if (t.address < RAM_BASE || t.address + t.width > RAM_BASE + ramBytes)
        throw new Error(
            `"${t.line}" names ${hexAddress(t.address)}, past the snapshots' ` +
                `${ramBytes / (1024 * 1024)} MB of RAM (${pastRam})`,
        );
}

/** A target's value in one snapshot, in its console's byte order: a lead as its module states,
 * a code's value unsigned. */
export function readTarget(t: CodeTarget, snap: Snapshot): number {
    if (t.kind !== 'lead') return valueAt(snap, t.address, t.width, false);
    switch (t.read) {
        case 'float': {
            const offset = t.address - RAM_BASE;
            return snap.layout.byteOrder === 'little'
                ? snap.ram.readFloatLE(offset)
                : snap.ram.readFloatBE(offset);
        }
        case 'flag':
            return (valueAt(snap, t.address, t.width, false) >> t.bit) & 1;
        case 'int':
            return valueAt(snap, t.address, t.width, t.signed);
    }
}

/* how many consecutive pairs of the series the target's value differs between */
function changesOf(t: CodeTarget, series: readonly Snapshot[]): number {
    return series.slice(1).filter((s, i) => {
        const before = series[i];
        return before !== undefined && !Object.is(readTarget(t, before), readTarget(t, s));
    }).length;
}

/** One line per target: the values at the chosen snapshots, and how often the series changes it. */
export function reportTarget(
    t: CodeTarget,
    at: readonly Snapshot[],
    series: readonly Snapshot[],
): string[] {
    const values = at.map(s => shown(t, readTarget(t, s)));
    const changes = changesOf(t, series);
    const lines = [
        `  ${t.line}  ${describeTarget(t)}: ${values.join(' → ')}  (changes in ${changes} of ${series.length - 1} steps)`,
    ];
    if (changes === 0)
        lines.push(
            t.kind === 'lead'
                ? "      never changes in this run: a value the run didn't touch"
                : "      never changes in this run: code the cheat patches, or a value the run didn't touch",
        );
    return lines;
}

/* a flag never set and never changed across the series says nothing: the flag run lists only the rest */
function flagEverSet(cheat: Cheat, series: readonly Snapshot[]): boolean {
    return cheat.targets.some(t => series.some(s => readTarget(t, s) !== 0));
}

const OPTIONS_SHOWN = 12;

/** What a placeholder's values mean, as the list names them, on one line. */
export function describeOptions(options: Cheat['options']): string | undefined {
    if (options.length === 0) return undefined;
    const shown = options.slice(0, OPTIONS_SHOWN).map(
        o =>
            `${o.value
                .toString(16)
                .toUpperCase()
                .padStart(o.value > 0xff ? 4 : 2, '0')} ${o.label}`,
    );
    const more = options.length > OPTIONS_SHOWN ? `, +${options.length - OPTIONS_SHOWN} more` : '';
    return `      values: ${shown.join(', ')}${more}`;
}

/** The flags `drive codes` takes on any console's series (a console's lists may take more). */
export const CODES_FLAGS: readonly string[] = ['at'];

/** What `printCodes` reports on: a loaded series and the cheats a console's lists name. */
export interface CodesRun {
    dir: string;
    series: readonly Snapshot[];
    flags: ReadonlyMap<string, string>;
    cheatsFile: string;
    /** the list's cheats, read once the series is known to be searchable */
    read: () => Cheat[];
    /** a flag list: only the flags ever set are shown */
    flagList: boolean;
    /** what an address past the snapshots' RAM most likely is, for the error */
    pastRam: string;
}

/** Prints each cheat's targets across the series (`--at` picks the snapshots shown). */
export function printCodes(run: CodesRun): number {
    const { dir, series, flags, cheatsFile } = run;
    const first = series[0];
    /* with one snapshot there are no steps, and "never changes" would be a verdict on nothing */
    guard(
        first && series.length >= 2,
        `${dir} has ${series.length} snapshots: need 2 or more to see what changes`,
    );
    guard(
        !series.some(s => s.ram.length !== first.ram.length),
        `${dir}: the snapshots differ in RAM size`,
    );
    const atFrames = atFramesOf(flags, series);
    const at = snapshotsAt(series, atFrames);
    const cheats = run.read();
    guard(
        cheats.some(c => c.targets.length > 0),
        `${cheatsFile} names no RAM value`,
    );
    for (const t of cheats.flatMap(c => c.targets)) checkInRam(t, first.ram.length, run.pastRam);
    process.stdout.write(
        `frames ${atFrames.join(', ')} (${series.length} snapshots in the series)\n`,
    );
    const shown = run.flagList ? cheats.filter(c => flagEverSet(c, series)) : cheats;
    if (run.flagList)
        process.stdout.write(
            `${cheats.length - shown.length} of ${cheats.length} flags never set in this run\n`,
        );
    for (const cheat of shown) {
        process.stdout.write(`${cheat.label}\n`);
        for (const t of cheat.targets)
            for (const line of reportTarget(t, at, series)) process.stdout.write(`${line}\n`);
        for (const s of cheat.skipped) process.stdout.write(`  ${s.line}  skipped: ${s.why}\n`);
        const options = describeOptions(cheat.options);
        if (options) process.stdout.write(`${options}\n`);
    }
    return 0;
}
