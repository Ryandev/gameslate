import { mappedElfBuildId, type LoadedBuild } from './elf.js';
import { mappedPeBuildId, type ReadImage } from './pe-memory.js';

/** The build id of a loaded library, read through `read` (offsets from its base): a Linux one's or,
 * in a game under Proton, a Windows one's. */
export function loadedBuildId(read: ReadImage): LoadedBuild {
    const elf = mappedElfBuildId(read);
    return elf.kind === 'none' ? mappedPeBuildId(read) : elf;
}
