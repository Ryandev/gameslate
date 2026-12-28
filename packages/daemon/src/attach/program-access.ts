import { processesOf, type Os } from '@gameslate/sources';
import type { ProgramAccess } from './program-attach.js';
import { openIdentified } from './windows-game-open.js';
import type { PathContext } from './windows-program-gate.js';
import { identifyProgram } from './windows-program-identity.js';

/**
 * What the PC-game reader asks of Windows, over the OS's two narrow openers (`Os.games`): none
 * when this OS has none (Linux reads a PC game through the launch wrapper). It binds the OS now,
 * as the emulator reader does, so a zip without koffi.node stops GameSlate naming the file
 * (WINMEM-09), not at a look that may never come. `context` is the PC's folders as the folder rule
 * judges them, or null before the plugins have loaded: nothing is identified then.
 */
export function osPrograms(os: Os, context: () => PathContext | null): ProgramAccess | null {
    const opener = os.games;
    if (opener === undefined) return null;
    os.bind();
    const processes = processesOf(os);
    return {
        list: () => processes.list(),
        identify: candidate => {
            const ctx = context();
            return ctx === null ? null : identifyProgram(opener.programs, candidate, ctx);
        },
        open: found => openIdentified(opener.games, found),
        refusalText: (exeName, refusal) => os.refusalText(exeName, refusal),
    };
}
