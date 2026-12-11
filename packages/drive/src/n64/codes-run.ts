import fs from 'node:fs';
import path from 'node:path';
import { allowsPoked, loadSeries, snapshotsAt } from './find-run.js';
import { hexAddress, RAM_BASE, typeName, valueAt, type Snapshot } from '../common/find.js';
import { toBigEndianRom } from '@gameslate/sources/consoles';
import { parseCheats, type Cheat, type CodeTarget } from './gameshark.js';
import { isProject64, parseProject64, romCountry, romCrcPair } from './project64.js';
import {
    flagCheats,
    hawkCheats,
    isHawkFlags,
    isScriptHawk,
    parseHawkFlags,
    parseScriptHawk,
} from './scripthawk.js';
import { sha1 } from './tas-run.js';

/* `gameslate drive codes`: each RAM value a cheat list names, read at every snapshot of a series */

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
    const what =
        t.kind === 'condition'
            ? `if ${t.compare} ${value}`
            : `${t.kind === 'button-write' ? 'on button, writes' : 'writes'} ${value}`;
    return `${typeName(t.width, 'unsigned')} ${hexAddress(t.address)} (${what})`;
}

const FLOAT_DIGITS = 6;

/* a float as printed: changes are counted on the exact value, so a slow drift still counts */
function shown(t: CodeTarget, value: number): number {
    return t.kind === 'lead' && t.read === 'float'
        ? Number(value.toPrecision(FLOAT_DIGITS))
        : value;
}

function checkInRam(t: CodeTarget, ramBytes: number): void {
    if (t.address + t.width > RAM_BASE + ramBytes)
        throw new Error(
            `"${t.line}" names ${hexAddress(t.address)}, past the snapshots' ` +
                `${ramBytes / (1024 * 1024)} MB of RAM (an Expansion Pak address, or another ROM's code)`,
        );
}

/** A target's value in one snapshot: a lead as its module states, a code's value unsigned. */
export function readTarget(t: CodeTarget, ram: Buffer): number {
    if (t.kind !== 'lead') return valueAt(ram, t.address, t.width, false);
    switch (t.read) {
        case 'float':
            return ram.readFloatBE(t.address - RAM_BASE);
        case 'flag':
            return (valueAt(ram, t.address, t.width, false) >> t.bit) & 1;
        case 'int':
            return valueAt(ram, t.address, t.width, t.signed);
    }
}

/* how many consecutive pairs of the series the target's value differs between */
function changesOf(t: CodeTarget, series: readonly Snapshot[]): number {
    return series.slice(1).filter((s, i) => {
        const before = series[i];
        return before !== undefined && !Object.is(readTarget(t, before.ram), readTarget(t, s.ram));
    }).length;
}

/** One line per target: the values at the chosen snapshots, and how often the series changes it. */
export function reportTarget(
    t: CodeTarget,
    at: readonly Snapshot[],
    series: readonly Snapshot[],
): string[] {
    const values = at.map(s => shown(t, readTarget(t, s.ram)));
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
    return cheat.targets.some(t => series.some(s => readTarget(t, s.ram) !== 0));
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

const SHA1 = /^[0-9a-f]{40}$/;

/**
 * Checks `romFile` made the snapshots in `dir`: `drive tas` files them under
 * `snapshots/<the ROM file's sha1>/<movie>/`.
 */
function checkSnapshotsRom(dir: string, romPath: string, romFile: Buffer): void {
    const made = path.basename(path.dirname(path.resolve(dir)));
    if (!SHA1.test(made))
        throw new Error(
            `can't tell which ROM made ${dir}: drive tas files snapshots under snapshots/<rom sha1>/`,
        );
    const given = sha1(romFile);
    if (given !== made)
        throw new Error(`${romPath} (sha1 ${given}) isn't the ROM that made ${dir} (sha1 ${made})`);
}

/**
 * The cheats in a GameShark list or a Project64 file. A Project64 file names its ROM, so it needs
 * `--rom`, which must be the ROM that made the snapshots in `dir` and the one the list's header
 * names: a list for another revision points at the wrong addresses.
 */
export function readCheatFile(
    text: string,
    flags: ReadonlyMap<string, string>,
    dir: string,
): Cheat[] {
    const romPath = flags.get('rom');
    if (isScriptHawk(text)) return readScriptHawk(text, flags);
    if (isHawkFlags(text)) {
        refuseOptions(flags, ['rom', 'version'], 'a ScriptHawk flag list');
        return flagCheats(parseHawkFlags(text), flagBase(flags));
    }
    if (flags.has('flag-base'))
        throw new Error('--flag-base places a ScriptHawk flag list; this is a cheat list');
    if (flags.has('version'))
        throw new Error('--version picks a ScriptHawk release; this is a cheat list');
    if (!isProject64(text)) {
        if (romPath) throw new Error('--rom checks a Project64 list; this list names no ROM');
        return parseCheats(text);
    }
    const list = parseProject64(text);
    const listed = `${list.rom.crc}${list.rom.name ? ` (${list.rom.name})` : ''}`;
    if (!romPath)
        throw new Error(
            `this Project64 list is for ROM ${listed}: give --rom <the snapshots' ROM>`,
        );
    const romFile = fs.readFileSync(romPath);
    checkSnapshotsRom(dir, romPath, romFile);
    const rom = toBigEndianRom(romFile);
    if (!rom) throw new Error(`${romPath} isn't an N64 ROM`);
    const crc = romCrcPair(rom);
    const country = romCountry(rom);
    if (crc !== list.rom.crc || country !== list.rom.country)
        throw new Error(
            `this list is for ROM ${listed} (country ${list.rom.country.toString(16)}), ` +
                `but ${romPath} is ${crc} (country ${country.toString(16)})`,
        );
    return list.cheats;
}

/* an option that only another kind of list uses is a mistake, not something to ignore */
function refuseOptions(flags: ReadonlyMap<string, string>, options: string[], file: string): void {
    const given = options.find(o => flags.has(o));
    if (given) throw new Error(`--${given} doesn't apply to ${file}`);
}

/* the flag block's guest address: the module works it out at run time, so it is given by hand */
function flagBase(flags: ReadonlyMap<string, string>): number {
    const given = flags.get('flag-base');
    if (!given)
        throw new Error("a ScriptHawk flag list needs --flag-base <the flag block's address>");
    const base = Number(given);
    if (!Number.isInteger(base) || base < 0)
        throw new Error(`--flag-base ${given} isn't an address`);
    return base >= RAM_BASE ? base : RAM_BASE + base;
}

/* A ScriptHawk module names its releases but not their ROMs, so the release is given by hand. */
function readScriptHawk(text: string, flags: ReadonlyMap<string, string>): Cheat[] {
    refuseOptions(flags, ['rom', 'flag-base'], 'a ScriptHawk Memory table');
    const module = parseScriptHawk(text);
    const version = flags.get('version') ?? (module.versions.length === 1 ? '1' : undefined);
    if (!version)
        throw new Error(
            `this ScriptHawk module covers ${module.versions.map((v, i) => `${i + 1} ${v}`).join(', ')}: ` +
                "give --version <number or name> for the snapshots' ROM",
        );
    return hawkCheats(module, version);
}

/** Runs `drive codes <dir> <cheats.txt> [--at …]`: prints each cheat's targets across the snapshots. */
export function runCodes(
    dir: string,
    cheatsFile: string,
    flags: ReadonlyMap<string, string>,
): number {
    const series = loadSeries(dir, allowsPoked(flags));
    const first = series[0];
    /* with one snapshot there are no steps, and "never changes" would be a verdict on nothing */
    if (!first || series.length < 2)
        throw new Error(
            `${dir} has ${series.length} snapshots: need 2 or more to see what changes`,
        );
    if (series.some(s => s.ram.length !== first.ram.length))
        throw new Error(`${dir}: the snapshots differ in RAM size`);
    const atList = flags.get('at');
    const atFrames = atList ? atList.split(',').map(Number) : series.map(s => s.frame);
    const at = snapshotsAt(series, atFrames);
    const text = fs.readFileSync(cheatsFile, 'utf8');
    const cheats = readCheatFile(text, flags, dir);
    if (!cheats.some(c => c.targets.length > 0))
        throw new Error(`${cheatsFile} names no RAM value`);
    for (const t of cheats.flatMap(c => c.targets)) checkInRam(t, first.ram.length);
    process.stdout.write(
        `frames ${atFrames.join(', ')} (${series.length} snapshots in the series)\n`,
    );
    const flagList = isHawkFlags(text);
    const shown = flagList ? cheats.filter(c => flagEverSet(c, series)) : cheats;
    if (flagList)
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
