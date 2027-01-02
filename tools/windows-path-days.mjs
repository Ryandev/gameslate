/*
 * Mabel's own plugin check on a throwaway Windows machine, and a day passing for it
 * (docs/specs/windows.md, WINDOWS-31, 35).
 */
import fs from 'node:fs';
import path from 'node:path';
import { asIfOff, fileAskKey } from './windows-path-follow.mjs';
import * as mabel from './windows-path-mabel.mjs';
import { comesUp, MINUTE_MS, oneMabelRuns, say } from './windows-path-steps.mjs';

/* a check comes a minute after the start, and a look every minute: two more of each fit in this */
export const LONG_ENOUGH_MS = 4 * MINUTE_MS;
const A_DAY_ON_MS = 25 * 60 * MINUTE_MS;

const installedFolder = places => path.join(places.data, 'installed');
export const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const filesOfPlugins = places => ({
    installed: path.join(installedFolder(places), 'installed.json'),
    checks: path.join(installedFolder(places), 'plugin-update-state.json'),
});

export async function pluginsNow() {
    const { plugins } = await mabel.askMabel('/api/plugins');
    return plugins
        .filter(plugin => plugin.installed)
        .map(({ id, version, installed, files }) => ({
            id,
            version,
            pinAsks: installed.index?.wants ?? [],
            reads: files.grants.map(fileAskKey),
            waiting: installed.update && {
                sha256: installed.update.sha256,
                shown: installed.update.shown,
                version: installed.update.version,
                automatic: installed.update.automatic,
                asks: installed.update.wants,
            },
            withMabel: installed.updatesWithMabel !== undefined,
            problem: installed.checkError,
        }));
}

/** The plugins' check after a start writes its time when it has installed what it may. */
export async function pluginCheckAfter(places, sinceMs) {
    const { checks } = filesOfPlugins(places);
    await mabel.waitFor(
        "the plugins' own check",
        () => fs.existsSync(checks) && readJson(checks).lastCheckAt >= sinceMs,
        LONG_ENOUGH_MS + 5 * MINUTE_MS,
    );
    const { lastFailure } = readJson(checks);
    if (lastFailure) throw new Error(`the plugins' check failed: ${lastFailure}`);
}

/** A runner can't wait a day, so Mabel's saved times are moved back while it is quit, and it is
 * started again: its plugins' daily check is due. When that start was. */
export async function startedADayOn(places) {
    say(mabel.throughTray(places, ['menu', 'quit']));
    await mabel.waitFor(
        'Mabel to leave',
        () => mabel.processesOf(places.app).length === 0,
        MINUTE_MS,
    );
    const files = filesOfPlugins(places);
    const moved = asIfOff(
        { installed: readJson(files.installed), checks: readJson(files.checks) },
        A_DAY_ON_MS,
    );
    for (const name of Object.keys(files))
        fs.writeFileSync(files[name], `${JSON.stringify(moved[name], null, 2)}\n`);
    const startedAt = Date.now();
    mabel.startFromStartMenu(places);
    await comesUp();
    oneMabelRuns(places);
    return startedAt;
}
