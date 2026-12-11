/*
 * Project64's cheat files (`Config/Cheats/<game> (U) (V1.0).cht`): one file per ROM revision, so
 * the best lead source for `gameslate drive codes`. A file names its ROM by the header's CRC pair
 * (`[A83E101A-E937B69D-C:45]`), then lists cheats as `$Name` lines, each followed by code lines and,
 * for a placeholder, option lines naming its values (`00 Off`, `0C (12:00 PM - Noon)`).
 */

import { addCodeLine } from './gameshark.js';
import { newCheat, type Cheat } from '../common/cheats.js';

/** The ROM a list was made for: its header's two CRC words, as the file writes them. */
export interface ListRom {
    crc: string;
    /** the header's country code (0x45, 'E', for the US), at ROM offset 0x3E */
    country: number;
    name?: string;
}

export interface Project64List {
    rom: ListRom;
    cheats: Cheat[];
}

const HEADER = /^\[([0-9A-Fa-f]{8}-[0-9A-Fa-f]{8})-C:([0-9A-Fa-f]{2})\]$/;
const OPTION = /^([0-9A-Fa-f]{2}|[0-9A-Fa-f]{4})\s+(.+)$/;

/*
 * A Project64 file names its ROM in a `[CRC1-CRC2-C:xx]` header; a GameShark list never does, and
 * may name a cheat "$999 Money".
 */
export function isProject64(text: string): boolean {
    return text.split(/\r?\n/).some(l => HEADER.test(l.trim()));
}

function readHeader(text: string, rom: ListRom | undefined): ListRom | undefined {
    const m = HEADER.exec(text);
    if (!m?.[1] || !m[2]) return undefined;
    if (rom) throw new Error(`a second ROM ("${text}"): give one game's file`);
    return { crc: m[1].toUpperCase(), country: parseInt(m[2], 16) };
}

function addOption(cheat: Cheat | undefined, text: string): boolean {
    const m = OPTION.exec(text);
    if (!m?.[1] || !m[2]) return false;
    if (!cheat) throw new Error(`"${text}" (an option) comes before any cheat`);
    /* an option names a placeholder's value; under a cheat without one it is a mangled code line */
    if (!cheat.targets.some(t => t.value === null))
        throw new Error(`"${text}" names a value, but ${cheat.label} has no placeholder (00??)`);
    cheat.options.push({ value: parseInt(m[1], 16), label: m[2] });
    return true;
}

/** Reads one game's Project64 file; any line it doesn't know throws. */
export function parseProject64(text: string): Project64List {
    const lines = text.split(/\r?\n/).map(l => l.trim());
    const cheats: Cheat[] = [];
    let rom: ListRom | undefined;
    for (let i = 0; i < lines.length;) {
        const line = lines[i] ?? '';
        const cheat = cheats.at(-1);
        let took = 1;
        if (line === '' || line.startsWith('Note=')) {
            /* notes are advice for the player, not facts about RAM */
        } else if (line.startsWith('$')) cheats.push(newCheat(line.slice(1)));
        else if (line.startsWith('Name=')) {
            if (!rom) throw new Error(`"${line}" comes before the ROM header ([CRC1-CRC2-C:xx])`);
            rom.name = line.slice('Name='.length);
        } else if (HEADER.test(line)) rom = readHeader(line, rom);
        else if (cheat) {
            const filed = addCodeLine(cheat, line, lines[i + 1]);
            if (filed) took = filed.took;
            else if (!addOption(cheat, line))
                throw new Error(`"${line}" isn't a Project64 cheat line`);
        } else throw new Error(`"${line}" comes before any cheat`);
        i += took;
    }
    if (!rom) throw new Error('the file names no ROM ([CRC1-CRC2-C:xx])');
    return { rom, cheats };
}

const CRC_OFFSET = 0x10;

const COUNTRY_OFFSET = 0x3e;

/** The ROM's header country code, which a Project64 header names after `C:`. */
export function romCountry(rom: Uint8Array): number {
    const country = rom[COUNTRY_OFFSET];
    if (country === undefined) throw new Error('the ROM is too short to have a header');
    return country;
}

/** The CRC pair a Project64 file would name for a big-endian ROM image (`A83E101A-E937B69D`). */
export function romCrcPair(rom: Uint8Array): string {
    if (rom.length < CRC_OFFSET + 8) throw new Error('the ROM is too short to have a header');
    const word = (at: number) =>
        Array.from(rom.subarray(at, at + 4), b => b.toString(16).padStart(2, '0'))
            .join('')
            .toUpperCase();
    return `${word(CRC_OFFSET)}-${word(CRC_OFFSET + 4)}`;
}
