import type { ProgramSystem } from './program-system-schema.js';

export const programSystem = (fileName: string): ProgramSystem =>
    /\.exe$/i.test(fileName) ? 'Windows' : 'Linux';

/** The systems a list of program file names covers, each once. */
export const programSystems = (fileNames: readonly string[]): Set<ProgramSystem> =>
    new Set(fileNames.map(programSystem));

export type WorksWhere = 'linux' | 'proton' | 'windows';
