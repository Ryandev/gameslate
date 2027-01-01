import { spawn } from 'node:child_process';
import path from 'node:path';
import { z } from 'zod';
import { guardNotNull } from '@mabelguide/sdk';
import { wallClockMs } from '@mabelguide/sources';
import type { FetchFn } from '../install/fetch-plugin.js';
import { LinuxUpdater, type GameAnswer } from '../updates/linux-updater.js';
import { BUILT_IN_STATEMENT_FLOOR } from '../updates/statement-floor.js';
import {
    SMALL_FETCH_TIMEOUT_MS,
    UPDATE_ROOT_KEY,
    ZIP_FETCH_TIMEOUT_MS,
} from '../updates/tester-updater.js';

/* `mabel.mjs apply-update`: the real PC behind the Linux updater (updates/linux-updater.ts). */

const HEALTH_TIMEOUT_MS = 30 * 1000;
const HealthSchema = z.object({ ok: z.literal(true), activeGameId: z.string().nullable() });

/** Whether the Mabel on this PC reads a game, from its own /healthz; null when it doesn't say. */
export async function askGame(port: number, timeoutMs = HEALTH_TIMEOUT_MS): Promise<GameAnswer> {
    try {
        const answer = await fetch(`http://127.0.0.1:${port}/healthz`, {
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!answer.ok) return null;
        return { reading: HealthSchema.parse(await answer.json()).activeGameId !== null };
    } catch (e) {
        /* Recovered: no answer, or not Mabel's, is "didn't say", and then nothing is installed */
        console.error('[updates] Mabel didn’t say whether a game is being read:', e);
        return null;
    }
}

/* its words go where this command's do: the journal, under the unit */
export function runToEnd(program: string, args: readonly string[]): Promise<number | null> {
    return new Promise((resolve, reject) => {
        const child = spawn(program, args, { stdio: ['ignore', 'inherit', 'inherit'] });
        child.on('error', reject);
        child.on('close', resolve);
    });
}

/** Runs the updater once over the install that `bundleDir` is, and returns its exit code. */
export async function runApplyUpdate(pc: {
    bundleDir: string;
    /** Mabel's socket, whose folder is its runtime folder; null where the OS has none */
    socketPath: string | null;
    port: number;
    version: string;
    fetchFor: (timeoutMs: number) => FetchFn;
}): Promise<number> {
    const { socketPath } = pc;
    guardNotNull(socketPath, 'this computer has no folder for requests');
    const updater = new LinuxUpdater({
        dataDir: pc.bundleDir,
        requestDir: path.dirname(socketPath),
        ownVersion: pc.version,
        rootKey: UPDATE_ROOT_KEY,
        floor: BUILT_IN_STATEMENT_FLOOR,
        now: wallClockMs,
        fetch: pc.fetchFor(SMALL_FETCH_TIMEOUT_MS),
        fetchLarge: pc.fetchFor(ZIP_FETCH_TIMEOUT_MS),
        askGame: () => askGame(pc.port),
        run: runToEnd,
    });
    await updater.run();
    return 0;
}
