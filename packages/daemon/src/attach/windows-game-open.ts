import type { GameOpener, GameRefused, MemoryReader } from '@mabelguide/sources';
import { guard } from '@mabelguide/sdk';
import { Identified } from './windows-program-identity.js';

/*
 * The one way a PC game is opened for reading (WINGAME-07): from an `Identified` program, which
 * only the identification makes. The opener it is given is `Os.games`' (the right to read lives
 * in the sources package, never here), and what it is asked to open is the run that was
 * identified: its process id, start time, build id and checked path, not any a caller names. It
 * must be called only after `ConsentDesk.mayReadRun` said yes for that same run (WINGAME-10).
 */

/** Opens the identified run for reading, or says why not. */
export function openIdentified(open: GameOpener, found: Identified): MemoryReader | GameRefused {
    guard(Identified.isMade(found), 'only an identified program is opened for reading');
    return open({
        pid: found.program.pid,
        startTime: found.program.startTime,
        buildId: found.entry.buildId,
        path: found.program.path,
    });
}
