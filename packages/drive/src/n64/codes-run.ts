import fs from 'node:fs';
import path from 'node:path';
import { RAM_BASE } from '../common/find.js';
import type { Cheat } from '../common/cheats.js';
import { printCodes } from '../common/codes-report.js';
import { allowsPoked, loadSeries, type SeriesReading } from '../common/snapshot-series.js';
import { N64_OLD_RAM_FORMATS } from './n64-snapshots.js';
import { pokedFrames } from './poke.js';
import { toBigEndianRom } from '@gameslate/sources/consoles/n64';
import { parseCheats } from './gameshark.js';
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

/** An N64 series: BizHawk runs leave poke markers (poke.ts), and its RAM is rdram.bin. */
export const N64_SERIES: SeriesReading = { pokedFrames, oldFormats: N64_OLD_RAM_FORMATS };

/** The flags `drive find` and `codes` take on an N64 series beyond every console's. */
export const N64_SEARCH_FLAGS = {
    find: ['poked'],
    codes: ['rom', 'version', 'flag-base', 'poked'],
} as const;

/** Runs `drive codes <dir> <cheats.txt> [--at …]` over N64 snapshots: GameShark and Project64
 * lists, ScriptHawk modules and flag lists. */
export function runCodes(
    dir: string,
    cheatsFile: string,
    flags: ReadonlyMap<string, string>,
): number {
    const series = loadSeries(dir, { ...N64_SERIES, allowPoked: allowsPoked(flags) });
    const other = series.find(s => s.layout.platform !== 'n64');
    if (other) throw new Error(`${dir} holds ${other.layout.platform} snapshots, not N64`);
    const text = fs.readFileSync(cheatsFile, 'utf8');
    return printCodes({
        dir,
        series,
        flags,
        cheatsFile,
        read: () => readCheatFile(text, flags, dir),
        flagList: isHawkFlags(text),
        pastRam: "an Expansion Pak address, or another ROM's code",
    });
}
