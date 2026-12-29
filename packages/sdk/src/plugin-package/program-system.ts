import { z } from 'zod';

/*
 * Which system a PC game's program file belongs to, from its file name alone: the core's own
 * reading, never a word a plugin gave (docs/specs/shell.md SHELL-72, plugins-separate.md
 * PLUGINS-68). A name ending `.exe` is a Windows program; any other is a Linux one (`Game.x86_64`,
 * `Game`). GameSlate reads Linux and Windows only.
 */

export const ProgramSystemSchema = z.enum(['Linux', 'Windows']);
export type ProgramSystem = z.infer<typeof ProgramSystemSchema>;

export const programSystem = (fileName: string): ProgramSystem =>
    /\.exe$/i.test(fileName) ? 'Windows' : 'Linux';

/** The systems a list of program file names covers, each once. */
export const programSystems = (fileNames: readonly string[]): Set<ProgramSystem> =>
    new Set(fileNames.map(programSystem));

export type WorksWhere = 'linux' | 'proton' | 'windows';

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
