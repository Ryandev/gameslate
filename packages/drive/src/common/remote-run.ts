import type { BizhawkHost } from './bizhawk-run.js';
import { LostSightError } from './run-files.js';

/* A BizHawk run on another machine than this one (the gaming PC, pc-host.ts), for bizhawk-run.ts */

/**
 * The run folder of a BizHawk on another machine. It is written here as for Windows, copied
 * there before BizHawk starts, and what BizHawk writes is copied back into it as the run goes,
 * so the run is watched and filed from here exactly as a Windows one.
 */
export interface RemoteRunFolder {
    /** copies the run folder, and BizHawk's config and firmware, there */
    push: (outDir: string, bizhawkDir: string) => void;
    /** copies what the run wrote there into `outDir`; never the run's inputs */
    pull: (outDir: string) => void;
    /** deletes the run folder there, with its copies of the movie, the game and any dump */
    remove: (outDir: string) => void;
    /** the machine, as messages name it ("the PC") */
    machine: string;
    /** how a person stops a run there by hand */
    stopHint: (pid: number) => string;
}

/* where BizHawk runs, and how to stop a run of it by hand, for messages */
export const machineOf = (host: BizhawkHost) => host.remote?.machine ?? 'Windows';
export const stopHintFor = (host: BizhawkHost, pid: number) =>
    host.remote?.stopHint(pid) ?? `Stop-Process -Id ${pid}`;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/*
 * The remote run's last files copied back, then its folder there deleted. A finished run whose
 * files can't be fetched throws, as it would file incomplete copies; a failed run's note joins
 * its own error. The remote folder is kept when the fetch fails, so nothing is lost.
 */
export function fetchRemoteRun(remote: RemoteRunFolder, outDir: string, finished: boolean): string {
    try {
        remote.pull(outDir);
        remote.remove(outDir);
        return '';
    } catch (e) {
        const why = `couldn't fetch the run's files from where BizHawk ran and delete them there (its run folder, with its copies of the movie and game, stays there): ${errorText(e)}`;
        if (finished) throw new Error(why, { cause: e });
        return `; ${why}`;
    }
}

/* a remote BizHawk's files copied back; one that can't be leaves the run playing there, as a lost interop call does */
export function pullOrLost(host: BizhawkHost, outDir: string): void {
    try {
        host.remote?.pull(outDir);
    } catch (e) {
        throw new LostSightError(
            `couldn't copy the run's files back from where BizHawk runs: ${errorText(e)}`,
            { cause: e },
        );
    }
}
