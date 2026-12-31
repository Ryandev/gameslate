import { PLATFORMS, READ_ON, type Platform, type ReadOn } from '@mabelguide/sources';
import { guard, worksWhere, type PluginManifest } from '@mabelguide/sdk';
import { WINDOWS_PROGRAMS, type WindowsProgram } from '../attach/windows-programs.js';

/*
 * On which systems a game can be read, Windows and Linux (SETTINGS-887, #1313): made from the
 * plugin's manifest, the consoles each system reads and the core's Windows list, never typed. A
 * program build is told by its name (`*.exe` is Windows', SETTINGS-833), an image build by the
 * console whose build-id form fits it.
 */

type ManifestGame = PluginManifest['games'][number];

/** The console whose build-id form fits `buildId`, or undefined when none does. Throws when two
 * do: a build could not be told apart then (SETTINGS-888). */
export function findConsoleOfBuild(
    buildId: string,
    platforms: readonly Platform[] = PLATFORMS,
): Platform | undefined {
    const fits = platforms.filter(p => p.buildIdForm?.test(buildId) === true);
    guard(fits.length < 2, () => `build ${buildId} fits the id form of ${fits.length} consoles`);
    return fits[0];
}

/** Whether a console is read on Windows: it names an emulator program Windows opens. */
export const consoleReadsOnWindows = (platform: Platform): boolean =>
    (platform.windowsEmulators ?? []).length > 0;

/** The systems a game reads on, Windows first; empty for a game nothing can read. */
export function gameSystems(
    pluginId: string,
    game: ManifestGame,
    programs: readonly WindowsProgram[] = WINDOWS_PROGRAMS,
    platforms: readonly Platform[] = PLATFORMS,
): ReadOn[] {
    const systems = new Set<ReadOn>();
    const listed = (buildId: string) =>
        programs.some(
            p => p.pluginId === pluginId && p.gameId === game.id && p.buildId === buildId,
        );
    for (const where of worksWhere(game.builds ?? [], listed) ?? [])
        systems.add(where === READ_ON.windows ? READ_ON.windows : READ_ON.linux);
    for (const build of game.builds ?? []) {
        if (build.kind !== 'image') continue;
        const platform = findConsoleOfBuild(build.id, platforms);
        /* no console claims it, so nothing reads it on either system; a test over the pinned
         * plugins fails on such a build (SETTINGS-888), which is how a new console is noticed */
        if (platform === undefined) continue;
        systems.add(READ_ON.linux);
        if (consoleReadsOnWindows(platform)) systems.add(READ_ON.windows);
    }
    return [READ_ON.windows, READ_ON.linux].filter(s => systems.has(s));
}

/** Whether a Windows PC reads the game. */
export const readsOnWindowsGame = (systems: readonly ReadOn[]): boolean =>
    systems.includes(READ_ON.windows);
