import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { guardNotNull } from '@mabelguide/sdk';
import { wallClockMs } from '@mabelguide/sources';
import { readCapped, type FetchFn } from '../install/fetch-plugin.js';
import { UPDATES_START_OFF_FILE } from '../config/updates-start.js';
import { savedSwitchIsOn } from '../updates/linux-looks.js';
import {
    LinuxUpdater,
    type GameAnswer,
    type LinuxUpdaterOptions,
} from '../updates/linux-updater.js';
import { BUILT_IN_STATEMENT_FLOOR } from '../updates/statement-floor.js';
import {
    SMALL_FETCH_TIMEOUT_MS,
    UPDATE_ROOT_KEY,
    ZIP_FETCH_TIMEOUT_MS,
} from '../updates/tester-updater.js';

/* `mabel.mjs apply-update`: the real PC behind the Linux updater (updates/linux-updater.ts). */

const SERVICE_ENVIRONMENT: readonly [string, ...string[]] = [
    'systemctl',
    '--user',
    'show',
    '-p',
    'Environment',
    '--value',
    'mabel.service',
];
const HEALTH_TIMEOUT_MS = 30 * 1000;
const HEALTH_MAX_BYTES = 4 * 1024;
const HealthSchema = z.object({ ok: z.literal(true), activeGameId: z.string().nullable() });

/** Whether the Mabel on this PC reads a game, from its own /healthz; null when it doesn't say. */
export async function askGame(port: number, timeoutMs = HEALTH_TIMEOUT_MS): Promise<GameAnswer> {
    try {
        const answer = await fetch(`http://127.0.0.1:${port}/healthz`, {
            /* this step is outside Mabel's box, so Mabel doesn't choose what it asks or how much it reads */
            redirect: 'error',
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!answer.ok) return null;
        return {
            reading:
                HealthSchema.parse(
                    JSON.parse((await readCapped(answer, HEALTH_MAX_BYTES, '/healthz')).toString()),
                ).activeGameId !== null,
        };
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

/** The port Mabel's service is set to, a player's own change of it included; null when it names none. */
export async function servicePort(service = SERVICE_ENVIRONMENT): Promise<number | null> {
    const [program, ...args] = service;
    try {
        const { stdout } = await promisify(execFile)(program, args, { timeout: 10 * 1000 });
        /* a drop-in's comes after the unit's own */
        const port = [...stdout.matchAll(/(?:^|\s)MABEL_PORT=(\d{1,5})(?=\s|$)/g)].at(-1)?.[1];
        return port === undefined ? null : Number(port);
    } catch (e) {
        /* Recovered: the port this command was given is asked instead, and a Mabel that isn't there
         * didn't say, so nothing is installed */
        console.error("[updates] Mabel's service doesn't say its port:", e);
        return null;
    }
}

export interface ApplyUpdatePc {
    bundleDir: string;
    /** Mabel's settings folder, where the Updates switch is saved */
    configDir: string;
    /** Mabel's socket, whose folder is its runtime folder; null where the OS has none */
    socketPath: string | null;
    port: number;
    version: string;
    fetchFor: (timeoutMs: number) => FetchFn;
}

export function updaterOptions(pc: ApplyUpdatePc): LinuxUpdaterOptions {
    const { bundleDir, configDir, socketPath } = pc;
    const updatesStartOffFile = path.join(bundleDir, UPDATES_START_OFF_FILE);
    guardNotNull(socketPath, 'this computer has no folder for requests');
    return {
        dataDir: bundleDir,
        requestDir: path.dirname(socketPath),
        ownVersion: pc.version,
        rootKey: UPDATE_ROOT_KEY,
        floor: BUILT_IN_STATEMENT_FLOOR,
        now: wallClockMs,
        fetch: pc.fetchFor(SMALL_FETCH_TIMEOUT_MS),
        fetchLarge: pc.fetchFor(ZIP_FETCH_TIMEOUT_MS),
        askGame: async () => askGame((await servicePort()) ?? pc.port),
        isSwitchOn: () => savedSwitchIsOn({ configDir, updatesStartOffFile }),
        run: runToEnd,
    };
}

/** Runs the updater once over the install that `bundleDir` is, and returns its exit code. */
export async function runApplyUpdate(pc: ApplyUpdatePc): Promise<number> {
    await new LinuxUpdater(updaterOptions(pc)).run();
    return 0;
}
