import type { SourceFacts } from '@mabelguide/sdk';
import { isHinted } from './never-read.js';

/**
 * Whether a source can read the program of file name `program` (GAMECODE-06): it names it in its
 * `executableHints` and has at least one build to match. A source with no builds can never read
 * anything, so it has no reading of the program to protect and no game to credit it to.
 */
export const readsProgram = (
    source: Pick<SourceFacts, 'executableHints' | 'supportedBuildIds'>,
    program: string,
): boolean => source.supportedBuildIds.size > 0 && isHinted(source, program);
