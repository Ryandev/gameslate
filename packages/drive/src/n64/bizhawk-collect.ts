import type { BizhawkHost } from '../common/bizhawk-run.js';
import { collectBizhawkMovie } from '../common/bizhawk-collect.js';
import { n64BizhawkConsole } from './bizhawk-run.js';

/**
 * Files the snapshots of an N64 run the command stopped watching (`--collect <id>`), where and
 * under the log name the run itself would have (common/bizhawk-run.ts).
 */
export function collectBizhawkRun(opts: {
    host: BizhawkHost;
    runId: string;
    snapshotDir: string;
    /** what the command line asked for: it must be what the run was started with */
    resumeFrom?: number;
}): Promise<Map<number, string>> {
    return collectBizhawkMovie({ ...opts, console: n64BizhawkConsole() });
}
