import {
    findHeldMark,
    findNetcmdRam,
    NetcmdConsoleMemory,
    type NetcmdConsole,
    type OpenTry,
} from '../common/netcmd-memory.js';
import { PSX_KSEG0_RAM } from './psx-gdb.js';
import type { RamMark } from '../common/netcmd-snapshot.js';
import { psxBuildId, PSX_RAM_BYTES, type PsxDisc } from './psx-disc.js';
import { psxBootAnchors, psxRamOffset } from './psx.js';

/*
 * The PlayStation over RetroArch's network commands (docs/specs/netcmd.md). pcsx_rearmed maps main
 * RAM at 0 for READ_CORE_MEMORY; Beetle PSX and SwanStation (2025-11 builds) give no map but answer
 * READ_CORE_RAM, RetroAchievements' addressing, with RAM at 0 (the spike, 2026-12-16). rcheevos
 * splits the PlayStation's RAM into the kernel's first 64 KB and the rest, so no READ_CORE_RAM
 * read crosses 0x10000.
 */

const RCHEEVOS_KERNEL_SEAM = 0x10000;

export const PSX_NETCMD: NetcmdConsole = {
    label: 'PlayStation',
    via: "RetroArch's core",
    rams: [
        { command: 'READ_CORE_MEMORY', base: 0, bytes: PSX_RAM_BYTES },
        { command: 'READ_CORE_RAM', base: 0, bytes: PSX_RAM_BYTES, seams: [RCHEEVOS_KERNEL_SEAM] },
    ],
    byteOrder: 'little',
    ramOffset: psxRamOffset,
};

/** The PlayStation in DuckStation, through its GDB server (docs/specs/duckstation.md): `m`
 * reaches main RAM at its KSEG0 address, and only there (DUCK-03). */
export const PSX_GDB: NetcmdConsole = {
    label: 'PlayStation',
    via: 'DuckStation',
    rams: [{ command: 'gdb-m', base: PSX_KSEG0_RAM, bytes: PSX_RAM_BYTES }],
    byteOrder: 'little',
    ramOffset: psxRamOffset,
};

/** The disc's code where the BIOS loads it, and its plugin's anchor: one is in RAM while the
 * game runs (NETCMD-10). */
export function psxRamMarks(disc: PsxDisc): RamMark[] {
    return psxBootAnchors(disc).map(a => ({ offset: a.ramOffset, bytes: a.needle }));
}

/**
 * The disc's game in the emulator's RAM, read as `console_` says (RetroArch's network commands,
 * DuckStation's GDB server), or null while RAM doesn't hold its code (the BIOS screen, another
 * game). Throws when the emulator gives no RAM (NETCMD-09).
 */
export async function psxLinkedMemory(
    open: OpenTry,
    disc: PsxDisc,
    console_: NetcmdConsole,
): Promise<NetcmdConsoleMemory | null> {
    const ram = await findNetcmdRam(open, console_);
    const mark = await findHeldMark(open, ram, psxRamMarks(disc));
    if (!mark) return null;
    return new NetcmdConsoleMemory({
        open,
        ram,
        console: console_,
        buildId: psxBuildId(disc),
        mark,
    });
}

/** The disc's game in RetroArch's RAM over network commands (NETCMD-08..10). */
export const psxNetcmdMemory = (open: OpenTry, disc: PsxDisc) =>
    psxLinkedMemory(open, disc, PSX_NETCMD);

/** The disc's game in DuckStation's RAM through its GDB server (DUCK-08). */
export const psxGdbMemory = (open: OpenTry, disc: PsxDisc) => psxLinkedMemory(open, disc, PSX_GDB);
