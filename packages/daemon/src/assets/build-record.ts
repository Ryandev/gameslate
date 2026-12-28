import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { wallClockMs } from '@gameslate/sources';
import {
    compareVersions,
    MapsBuilderSchema,
    PluginVersionSchema,
    Sha256Schema,
    type MapsBuilt,
    type MapsCode,
} from '@gameslate/sdk';
import { z } from 'zod';
import { MANIFEST } from './writer.js';

/*
 * When a game's maps were last built whole: written after every run, but the time moves only for
 * a run that finished with nothing failed (manifest.json is rewritten by every run, cancelled and
 * failed ones too, so its own time says nothing). Kept next to the outputs, so deleting the folder
 * forgets it too. It also names the asset code that built all of the maps, so the cog and the Map
 * can say when the installed plugin's code is another (SETTINGS-45, MAP-17).
 */

const RECORD_FILE = '.last-build.json';

/** A plugin's asset code: its plugin, and `sha256`, its identity (`assetCodeHash`). */
const AssetCodeSchema = MapsBuilderSchema.extend({ sha256: Sha256Schema });

/** What a build is compared by: the asset code's pinned sha256 with those of the WebAssembly
 * modules it may load (every one the manifest lists), which change the maps too. A release that
 * changed neither builds the same maps. tools/demo-session.mjs computes the same. */
export function assetCodeHash(
    assetsSha256: string,
    wasm: ReadonlyArray<{ file: string; sha256: string }>,
): string {
    const modules = wasm.map(w => `${w.file}:${w.sha256}`).sort();
    return createHash('sha256')
        .update(JSON.stringify([assetsSha256, modules]))
        .digest('hex');
}
export type AssetCode = z.infer<typeof AssetCodeSchema>;

/** The installed plugin's asset code for one game: `mapsSince` is the first plugin version whose
 * maps for this game come out as the installed ones do (the manifest's, SETTINGS-151). Never
 * recorded: a build records the `AssetCode` alone. */
export type InstalledAssetCode = AssetCode & { mapsSince?: string | undefined };

const BuildRecordSchema = z.object({
    schemaVersion: z.literal(1),
    /** the last run that built or kept every asset; null when none has */
    builtAt: z.string().datetime().nullable(),
    /** the asset code every map came from; absent before any run did that one way, or in a record
     * from before this was kept (2026-12-13): both read as older */
    builtWith: AssetCodeSchema.optional(),
    /** a run that began and has not ended (written before its first part): one found still here
     * was cut short, by the PC switching off or the update, and its maps are unfinished (MAP-85) */
    started: z
        .object({
            sha256: Sha256Schema,
            at: z.string().datetime(),
            /** the process that began it: one still alive is a run in progress, not a cut-short one
             * (MAP-106); absent in a record from before this was kept */
            pid: z.number().int().positive().optional(),
            /** the asset code of the run this one superseded, which `lastRun` held until now: a retry
             * of that code's own run can tell (SETTINGS-537) */
            previousSha256: Sha256Schema.optional(),
        })
        .optional(),
    /** how the last run ended, with the asset code it ran: the PC does not start that one again
     * by itself after a cancel or a failure (MAP-81) */
    lastRun: z
        .object({ outcome: z.enum(['done', 'failed', 'cancelled']), sha256: Sha256Schema })
        .optional(),
});

const isMissing = (e: unknown) => e instanceof Error && 'code' in e && e.code === 'ENOENT';

/** A file's text, or null when it doesn't exist; any other failure (an unreadable folder, a file
 * where the folder should be) throws. */
function readIfThere(file: string): string | null {
    try {
        return fs.readFileSync(file, 'utf8');
    } catch (e) {
        if (isMissing(e)) return null;
        throw e;
    }
}

type BuildRecord = z.infer<typeof BuildRecordSchema>;

/** The record as written, or null when there's none: a change means screens should look again. */
export const recordText = (outDir: string): string | null =>
    readIfThere(path.join(outDir, RECORD_FILE));

/**
 * What screens show of the maps: the extracted locations manifest as written (null before any) and
 * which code built them (MAP-17). A change means they should look again.
 */
export const mapsShown = (outDir: string): string => {
    return [readIfThere(path.join(outDir, MANIFEST)), recordText(outDir)].join('\n');
};

/** null when absent (before a first run, or a build from before this was recorded) */
function readRecord(outDir: string): BuildRecord | null {
    const text = readIfThere(path.join(outDir, RECORD_FILE));
    return text === null ? null : BuildRecordSchema.parse(JSON.parse(text));
}

/* The record a run builds on. One that can't be read is replaced, not kept: it holds no time and
 * no code, so only this run's own (a whole run's) are written and any other run leaves the maps
 * older, which the cog and the Map say. Throwing here would fail the rebuild that fixes it. */
function readEarlierRecord(outDir: string): BuildRecord | null {
    try {
        return readRecord(outDir);
    } catch {
        /* Recovered: a damaged or unreadable earlier record (an absent one never reaches here) means
         * the caller builds from scratch (null) */
        return null;
    }
}

/** Records a run's outcome. A run that built nothing new keeps the earlier time, if any: the maps
 * are those built then. `code` is recorded as what built the maps only when every map is this
 * run's (`replacedAll`, nothing failed or cancelled); any other run leaves a mix, and keeps the
 * earlier record's (SETTINGS-46). */
export function recordRun(
    outDir: string,
    run: {
        outcome: 'done' | 'failed' | 'cancelled';
        built: number;
        replacedAll: boolean;
        /** something was kept, and every kept part's stamp is of this run's key (this code) */
        keptFromThisCode?: boolean;
    },
    code: AssetCode,
    now: Date,
): void {
    const earlier = readEarlierRecord(outDir);
    const earlierAt = earlier?.builtAt ?? null;
    const done = run.outcome === 'done';
    const whole = done && (run.built > 0 || earlierAt === null);
    /* A retry of this same code's unfinished run (SETTINGS-537): no code is recorded to be mixed
     * with, and the run before it was this code's, so the parts it kept are its own. */
    const finishesOwnRun =
        run.keptFromThisCode === true &&
        earlier !== null &&
        !earlier.builtWith &&
        earlier.started?.previousSha256 === code.sha256;
    const builtWith =
        done && (run.replacedAll || finishesOwnRun) ? builderOf(code) : earlier?.builtWith;
    const record: BuildRecord = {
        schemaVersion: 1,
        builtAt: whole ? now.toISOString() : earlierAt,
        ...(builtWith ? { builtWith } : {}),
        lastRun: { outcome: run.outcome, sha256: code.sha256 },
    };
    writeRecord(outDir, record);
}

/* the code as a record keeps it: what an installed plugin adds for judging (`mapsSince`) stays out */
const builderOf = (code: AssetCode): AssetCode => ({
    pluginId: code.pluginId,
    name: code.name,
    version: code.version,
    sha256: code.sha256,
});

function writeRecord(outDir: string, record: BuildRecord): void {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, RECORD_FILE), `${JSON.stringify(record, null, 2)}\n`);
}

/** Records that a run is about to build parts, before the first is written: a record left like
 * this is a run that was cut short (`unfinishedRun`). The earlier time and code are kept; the
 * earlier outcome goes, since this run supersedes it. */
export function recordStarted(
    outDir: string,
    code: AssetCode,
    now: Date,
    pid: number = process.pid,
): void {
    const earlier = readEarlierRecord(outDir);
    writeRecord(outDir, {
        schemaVersion: 1,
        builtAt: earlier?.builtAt ?? null,
        ...(earlier?.builtWith ? { builtWith: earlier.builtWith } : {}),
        started: {
            sha256: code.sha256,
            at: now.toISOString(),
            pid,
            ...(earlier?.lastRun ? { previousSha256: earlier.lastRun.sha256 } : {}),
        },
    });
}

/* whether another process than this one is alive: signal 0 only asks (EPERM: alive, not ours) */
export function aliveElsewhere(pid: number): boolean {
    if (pid === process.pid) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        const code = e instanceof Error && 'code' in e ? e.code : undefined;
        /* Recovered: ESRCH means no such process, so the run is over; EPERM means it is there */
        if (code === 'ESRCH') return false;
        if (code === 'EPERM') return true;
        /* Not recovered: any other code says nothing of the process, and reading it as "not
         * running" would let a second build into a folder one is writing. The caller reports it
         * (`attempt` in launch-build.ts logs it and builds nothing), so the next launch asks again. */
        throw new Error(`could not tell whether process ${pid} is running`, { cause: e });
    }
}

/** Records how a run ended that built nothing (cancelled while it fetched its downloads, failed
 * before it started, or found nothing in its folder), so the PC does not start it again by itself.
 * Maps built before records were kept (`unknown`) are left as they are. */
export function recordEnded(
    outDir: string,
    outcome: 'failed' | 'cancelled',
    code: AssetCode,
): void {
    const earlier = readEarlierRecord(outDir);
    if (!earlier && readIfThere(path.join(outDir, MANIFEST)) !== null) return;
    writeRecord(outDir, {
        schemaVersion: 1,
        builtAt: earlier?.builtAt ?? null,
        ...(earlier?.builtWith ? { builtWith: earlier.builtWith } : {}),
        lastRun: { outcome, sha256: code.sha256 },
    });
}

/* Slack for the boot time being computed from `os.uptime()` and the wall clock, which differ by
 * clock rounding and skew. Erring toward "after boot" keeps a possibly live run held back. */
const BOOT_MARGIN_MS = 10_000;

/* A pid written before the PC last started is some other program's now (processes started at boot
 * get much the same numbers each time), so the run it began was cut short (MAP-106). */
function beganBeforeBoot(
    startedAt: string,
    clock: { nowMs: number; uptimeSeconds: number },
): boolean {
    const bootMs = clock.nowMs - clock.uptimeSeconds * 1000;
    return Date.parse(startedAt) < bootMs - BOOT_MARGIN_MS;
}

/** What the PC knows of the game's last run, for starting a build by itself (MAP-81, MAP-85):
 * `unfinished` when one began and never ended, else how the last one ended and with which asset
 * code; null when none is recorded or the record can't be read. */
export function lastRunOf(
    outDir: string,
    clock: { nowMs: number; uptimeSeconds: number } = {
        nowMs: wallClockMs(),
        uptimeSeconds: os.uptime(),
    },
): {
    unfinished: boolean;
    /** the unfinished run belongs to another process still alive (`extract-assets` in a terminal) */
    runningElsewhere: boolean;
    outcome: 'done' | 'failed' | 'cancelled' | null;
    sha256: string | null;
} | null {
    const record = readEarlierRecord(outDir);
    if (!record) return null;
    return {
        unfinished: record.started !== undefined,
        runningElsewhere:
            record.started?.pid !== undefined &&
            !beganBeforeBoot(record.started.at, clock) &&
            aliveElsewhere(record.started.pid),
        outcome: record.lastRun?.outcome ?? null,
        sha256: record.lastRun?.sha256 ?? null,
    };
}

/* Compared by the code's hash: a release that left its asset code alone built the same maps. A
 * different hash is judged again by the version, when the game says since which plugin version
 * its maps are the same (`mapsSince`): the bundle changes with a game's text and with the plugin's
 * other games, and only the game's own maps matter (SETTINGS-151). */
function codeOf(builtWith: AssetCode | undefined, installed: InstalledAssetCode | null): MapsCode {
    const builder = builtWith
        ? { pluginId: builtWith.pluginId, name: builtWith.name, version: builtWith.version }
        : null;
    /* nothing installed can rebuild them: never "rebuild", never current */
    if (!installed) return { state: 'unbuildable', builtWith: builder };
    if (builtWith?.sha256 === installed.sha256) return { state: 'current' };
    if (builtWith && sameMapsByVersion(builtWith, installed)) return { state: 'current' };
    return { state: 'older', builtWith: builder };
}

/* built by the installed plugin, at a version from `mapsSince` up to the installed one; a version
 * that isn't major.minor.patch (a record is a file) says nothing, so the hash stands */
function sameMapsByVersion(builtWith: AssetCode, installed: InstalledAssetCode): boolean {
    if (installed.mapsSince === undefined || builtWith.pluginId !== installed.pluginId)
        return false;
    if (!PluginVersionSchema.safeParse(builtWith.version).success) return false;
    return (
        compareVersions(builtWith.version, installed.mapsSince) >= 0 &&
        compareVersions(builtWith.version, installed.version) <= 0
    );
}

/** Whether a game's maps are built in `outDir`, when, and whether by the `installed` asset code
 * (null: the game has none now, so no maps are current). Counted by runs, not locations: a game
 * may build only meshes or routes. A build from before runs were recorded is unknown, never "not
 * built", and older. */
export function readMapsBuilt(outDir: string, installed: InstalledAssetCode | null): MapsBuilt {
    try {
        const record = readRecord(outDir);
        if (record) {
            /* a run that began after the failure drops `lastRun` (recordStarted), so this is the
             * latest word (SETTINGS-140) */
            const failed =
                record.lastRun?.outcome === 'failed' ? { lastBuildFailed: true as const } : {};
            return record.builtAt
                ? {
                      state: 'built',
                      at: record.builtAt,
                      code: codeOf(record.builtWith, installed),
                      ...failed,
                  }
                : { state: 'none', ...failed };
        }
        /* a run from before this was recorded (whole, cancelled or failed: it can't say) */
        return readIfThere(path.join(outDir, 'manifest.json')) !== null
            ? {
                  state: 'unknown',
                  reason: 'built before build times were recorded',
                  code: codeOf(undefined, installed),
              }
            : { state: 'none' };
    } catch (e) {
        /* Recovered: a failed inspection is reported as the 'unknown' state with its reason, not
         * as a guess about the install */
        return { state: 'unknown', reason: e instanceof Error ? e.message : String(e), code: null };
    }
}
