import fs from 'node:fs';
import path from 'node:path';
import type { ConsoleImage, Platform } from '@mabelguide/sources';
import { CODES_FLAGS } from './common/codes-report.js';
import { FIND_FLAGS, runFind } from './common/find-run.js';
import { platformOfSeries, type SeriesReading } from './common/snapshot-series.js';
import { withoutPath } from './common/without-path.js';
import { guard, guardNotNull } from '@mabelguide/sdk';

/*
 * What drive does for each console, in one table the commands look up by platform id (drive.ts
 * builds it from each console's folder). A console drive has no entry for is refused by name,
 * never sent to another console's code.
 */

export interface DriveConsole {
    /** the platform id, as the sources' platform and a snapshot's ram.json name it */
    id: string;
    /** `drive attract <game> <frames> …` for this console's game */
    attract?: (run: {
        game: string;
        length: string;
        flags: ReadonlyMap<string, string>;
        log: (line: string) => void;
    }) => Promise<number>;
    /** `drive tas <movie> <game> <frames> …` for this console's movie and game (the N64's is drive.ts's own) */
    tas?: (run: {
        moviePath: string;
        game: string;
        frameList: string;
        flags: ReadonlyMap<string, string>;
        log: (line: string) => void;
    }) => Promise<number>;
    /** `drive codes` over this console's series, with its own cheat lists */
    codes: (dir: string, cheats: string, flags: ReadonlyMap<string, string>) => number;
    /** how its series are read: its poke markers, its older RAM files */
    series: SeriesReading;
    /** the flags `find` and `codes` take on its series beyond every console's */
    searchFlags: { find: readonly string[]; codes: readonly string[] };
}

/** The console with `id`; throws, saying what drive can't do, when there is none. */
export function driveConsole(
    consoles: readonly DriveConsole[],
    id: string,
    doing: string,
): DriveConsole {
    const known = consoles.find(c => c.id === id);
    guard(known, `drive can't ${doing} ${id} yet`);
    return known;
}

/** The game image `file` is; undefined when no console reads it. */
export function findImage(file: string, platforms: readonly Platform[]): ConsoleImage | undefined {
    const args = [path.resolve(file)];
    for (const platform of platforms) {
        const image = platform.identify(args);
        if (image) return image;
    }
    return undefined;
}

/** What a plugin's manifest pins `file` by, as a build of kind `image` (SETTINGS-49): its build
 * id and its sha1 in the console's own form (an N64 ROM's in big-endian order whatever the dump's,
 * a PS1 disc's data track). */
export async function imagePinOf(
    file: string,
    platforms: readonly Platform[],
): Promise<{ id: string; sha1: string }> {
    const image = findImage(file, platforms);
    guard(image, `${path.basename(file)} isn't a game image any console reads`);
    return { id: image.buildId, sha1: await image.sha1() };
}

/** The platform whose game `file` is ("n64", "psx"), or undefined when none reads it. */
export function platformOfGame(file: string, platforms: readonly Platform[]): string | undefined {
    const args = [path.resolve(file)];
    return platforms.find(p => p.identify(args) !== null)?.id;
}

/**
 * The `tas` of the console whose game the file is; a file that isn't there yet is taken for the
 * N64's, whose flag checks come before any file is read. A game that can't be read is named by
 * neither path nor file name.
 */
export function tasOfGame(
    consoles: readonly DriveConsole[],
    platforms: readonly Platform[],
    game: string,
): NonNullable<DriveConsole['tas']> {
    const id =
        (fs.existsSync(game) && withoutPath('the game', () => platformOfGame(game, platforms))) ||
        'n64';
    const replay = driveConsole(consoles, id, 'replay a TAS on').tas;
    guardNotNull(replay, `drive can't replay a TAS on ${id} yet`);
    return replay;
}

function refuseFlags(
    flags: ReadonlyMap<string, string>,
    allowed: readonly string[],
    on: string,
): void {
    const other = [...flags.keys()].find(f => !allowed.includes(f));
    guard(!other, `--${other} doesn't apply to ${on}`);
}

/** `find <dir>` or `codes <dir> <cheats>`, over a series of whichever console made it. */
export function searchSeries(
    consoles: readonly DriveConsole[],
    search: {
        command: 'find' | 'codes';
        dir: string;
        cheats?: string;
        flags: ReadonlyMap<string, string>;
    },
): number {
    const { command, dir, cheats, flags } = search;
    const id = platformOfSeries(
        dir,
        consoles.flatMap(c => c.series.oldFormats),
    );
    const console = driveConsole(consoles, id, `search snapshots of`);
    const on = `${command} on ${id} snapshots`;
    if (command === 'find') {
        refuseFlags(flags, [...FIND_FLAGS, ...console.searchFlags.find], on);
        return runFind(dir, flags, console.series);
    }
    guard(cheats !== undefined, 'codes needs a cheat list');
    refuseFlags(flags, [...CODES_FLAGS, ...console.searchFlags.codes], on);
    return console.codes(dir, cheats, flags);
}
