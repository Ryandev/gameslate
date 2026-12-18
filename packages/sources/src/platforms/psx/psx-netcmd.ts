import {
    findHeldMark,
    findNetcmdRam,
    NetcmdConsoleMemory,
    type NetcmdConsole,
    type OpenTry,
} from '../common/netcmd-memory.js';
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
    rams: [
        { command: 'READ_CORE_MEMORY', base: 0, bytes: PSX_RAM_BYTES },
        { command: 'READ_CORE_RAM', base: 0, bytes: PSX_RAM_BYTES, seams: [RCHEEVOS_KERNEL_SEAM] },
    ],
    byteOrder: 'little',
    ramOffset: psxRamOffset,
};

/** The disc's code where the BIOS loads it, and its plugin's anchor: one is in RAM while the
 * game runs (NETCMD-10). */
export function psxRamMarks(disc: PsxDisc): RamMark[] {
    return psxBootAnchors(disc).map(a => ({ offset: a.ramOffset, bytes: a.needle }));
}

/**
 * The disc's game in RetroArch's RAM over network commands, or null while RAM doesn't hold its
 * code (the BIOS screen, another game). Throws when the core gives no RAM (NETCMD-09).
 */
export async function psxNetcmdMemory(
    open: OpenTry,
    disc: PsxDisc,
): Promise<NetcmdConsoleMemory | null> {
    const ram = await findNetcmdRam(open, PSX_NETCMD);
    const mark = await findHeldMark(open, ram, psxRamMarks(disc));
    if (!mark) return null;
    return new NetcmdConsoleMemory({
        open,
        ram,
        console: PSX_NETCMD,
        buildId: psxBuildId(disc),
        mark,
    });
}
