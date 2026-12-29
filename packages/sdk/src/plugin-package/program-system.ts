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
