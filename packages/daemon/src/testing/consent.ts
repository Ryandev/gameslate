import fs from 'node:fs';
import path from 'node:path';
import { PluginManifestSchema, SDK_API, type PluginManifest } from '@mabelguide/sdk';
import { MabelDaemon } from '../server.js';
import type { PluginControl } from '../plugins/control.js';
import type { LoadedPlugins } from '../plugins/loader.js';
import type { EmulatorDesk } from '../attach/emulator-question.js';
import { emptyPluginControl, loaded } from './plugin-control.js';

/* A daemon with a loaded plugin that lists one build of game `gameId`, and the player's Allow for
 * it already remembered, so a test of what a launch wrapper streams starts from "answered"
 * (SETTINGS-108). Without the Allow it is the first-time prompt's own start. */

export const BUILD_ID = 'abc';

/** A build a test lists: a program unless it says it is an image, with its sha1 */
export interface ListedBuild {
    id: string;
    name: string;
    kind?: 'program' | 'image';
    sha1?: string;
}

export function pluginListing(gameId: string, builds: ListedBuild[]): LoadedPlugins {
    const base = loaded();
    return {
        ...base,
        plugins: base.plugins.map(p => ({
            ...p,
            manifest: {
                ...p.manifest,
                games: p.manifest.games.map(g => ({
                    ...g,
                    id: gameId,
                    builds: builds.map(b => ({ kind: 'program' as const, ...b })),
                })),
            },
        })),
    };
}

export function writeAllow(dir: string, gameId: string, builds: string[], listed = builds): void {
    fs.writeFileSync(
        path.join(dir, 'reading-consents.json'),
        JSON.stringify({
            entries: [{ pluginId: 'demo', gameId, builds, listed, answer: 'allow' }],
        }),
    );
}

export function wireAllowed(daemon: MabelDaemon, dir: string, gameId = 'g'): void {
    writeAllow(dir, gameId, [BUILD_ID]);
    const control = emptyPluginControl(dir, undefined, daemon.consent);
    control.setLoaded(pluginListing(gameId, [{ id: BUILD_ID, name: 'Build' }]));
    daemon.setPluginControl(control);
}

/** A manifest of one plugin listing `builds` for one game, parsed as a real one is. */
export function manifestOf(spec: {
    id: string;
    name?: string;
    version?: string;
    gameId?: string;
    title?: string;
    builds: { id: string; name: string; version?: string; kind?: 'program' | 'image' }[];
}): PluginManifest {
    return PluginManifestSchema.parse({
        id: spec.id,
        name: spec.name ?? `${spec.id} plugin`,
        version: spec.version ?? '1.0.0',
        sdkApi: SDK_API,
        /* a build's version needs a newer sdk (SETTINGS-621) */
        ...(spec.builds.some(b => b.version !== undefined) ? { minSdk: '0.31.0' } : {}),
        testedWith: ['1.0.0'],
        code: { file: 'live.js', sha256: 'a'.repeat(64) },
        games: [
            {
                id: spec.gameId ?? 'g',
                title: spec.title ?? 'Game',
                inputs: [{ label: 'Copy', folders: ['~/Games/g'] }],
                downloads: [],
                /* every build says its kind (SETTINGS-832): a program unless the test says */
                builds: spec.builds.map(b => ({ kind: 'program', ...b })),
            },
        ],
    });
}

/** A desk that has the player's Allow for everything, for tests of a direct reader (the
 * emulator's, RetroArch's) that aren't about the question. */
export const allowingDesk = (): EmulatorDesk => ({
    standing: () => ({ kind: 'read' }),
    notReadLine: () => '',
    fromEmulator: () => {},
    mayReadRun: () => true,
    runEnded: () => {},
    handedOver: () => {},
});

/** A real daemon (not started) whose plugin lists `builds` of game `g`, with nothing answered, for
 * tests of what a direct reader asks and what its states reach. */
export function readerDaemon(
    dir: string,
    builds: ListedBuild[],
): {
    daemon: MabelDaemon;
    control: PluginControl;
    update: (builds: ListedBuild[]) => void;
} {
    const daemon = new MabelDaemon({
        port: 0,
        webDistDir: dir,
        configDir: dir,
        localAssetsDir: dir,
        ipcSocketPath: path.join(dir, 's.sock'),
        network: { saved: false, fixed: false },
    });
    const control = emptyPluginControl(dir, undefined, daemon.consent);
    /* the plugin's update lists these builds from now on */
    const update = (listed: { id: string; name: string }[]) =>
        control.setLoaded(pluginListing('g', listed));
    update(builds);
    daemon.setPluginControl(control);
    return { daemon, control, update };
}

/* A process table where one launch wrapper is connected and every pid below 1000 runs under it: the
 * ordinary case, a wrapper in the host's own process namespace (SETTINGS-545). */
export const UNDER_A_WRAPPER = {
    wrappers: () => [{ pid: 1000, startTime: 't' }],
    readStat: (pid: number) => ({ ppid: pid === 1000 ? 1 : 1000, startTime: 't' }),
};
