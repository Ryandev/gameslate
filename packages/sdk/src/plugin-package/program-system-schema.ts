import { z } from 'zod';
import { programSystem } from './program-system.js';
import type { WorksWhere } from './program-system.js';

/*
 * Which system a PC game's program file belongs to, from its file name alone: the core's own
 * reading, never a word a plugin gave (docs/specs/shell.md SHELL-72, plugins-separate.md
 * PLUGINS-68). A name ending `.exe` is a Windows program; any other is a Linux one (`Game.x86_64`,
 * `Game`). Mabel reads Linux and Windows only.
 */

export const ProgramSystemSchema = z.enum(['Linux', 'Windows']);
export type ProgramSystem = z.infer<typeof ProgramSystemSchema>;

/**
 * Where a PC game works (SETTINGS-833), from its manifest's builds: `linux` for a program not named
 * `*.exe`, `proton` for one that is and the core's own Windows list does not name (the Windows
 * version, which Proton runs), and `windows` for one `listed` says that list names (those were
 * tested on real Windows only, so they never say Proton). Nothing for a game with no program
 * build (read in an emulator, from a disc).
 */
export function worksWhere(
    builds: readonly { id: string; name: string; kind?: string | undefined }[],
    listed: (buildId: string) => boolean,
): WorksWhere[] | undefined {
    const programs = builds.filter(b => b.kind === 'program');
    const windows = programs.filter(
        b => programSystem(b.name) === ProgramSystemSchema.enum.Windows,
    );
    const where: WorksWhere[] = [
        ...(programs.some(b => programSystem(b.name) === ProgramSystemSchema.enum.Linux)
            ? (['linux'] as const)
            : []),
        ...(windows.some(b => !listed(b.id)) ? (['proton'] as const) : []),
        ...(windows.some(b => listed(b.id)) ? (['windows'] as const) : []),
    ];
    return where.length > 0 ? where : undefined;
}
