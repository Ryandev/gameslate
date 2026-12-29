import fs from 'node:fs';
import path from 'node:path';
import { currentOs, parsePeFile, PLATFORMS, processesOf } from '@gameslate/sources';
import type { PinnedSource } from '../config/build-pins.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import { gameCodeBeside } from './game-code.js';
import { matchPeImages, type NoticeGame } from './process-match.js';

/*
 * A Windows game Steam started under Proton without GameSlate's launch option (SHELL-73). Under the
 * installed service its `exe` and `maps` are refused, so the PE mapped into it can't be found; its
 * command line is readable, and Wine writes the game's own Windows path at its start.
 */

const WINDOWS_PROGRAM = /^([a-z]):[\\/](.+\.exe)$/i;

/* Where a Windows path leads on this PC. Proton makes two drives for a game: Z: is `/`, and S: is
 * the Steam library the game is in, whichever that is, or that library's `steamapps` where the
 * folder above can't be written (Proton's `get_validated_steamapps_parent`). Any other drive (C: is
 * the prefix, whose place only the refused environment gives) leads nowhere known. */
function linuxPathsOf(program: string, steamLibraries: () => readonly string[]): string[] {
    const [, drive, rest] = WINDOWS_PROGRAM.exec(program) ?? [];
    if (drive === undefined || rest === undefined) return [];
    const below = rest.replace(/\\/g, '/');
    switch (drive.toLowerCase()) {
        case 'z':
            return [path.posix.join('/', below)];
        case 's':
            return steamLibraries()
                .flatMap(library => [library, path.posix.join(library, 'steamapps')])
                .map(root => path.posix.join(root, below))
                .filter(file => fs.existsSync(file));
        default:
            return [];
    }
}

/** What finding a Windows game needs beside the process and the plugins. */
export interface WindowsGameContext {
    hashes: ImageHashes;
    /** Steam's libraries on this PC, asked only for a path on Proton's S: drive */
    steamLibraries: () => readonly string[];
}

/**
 * The Windows game a process whose path was refused is running, for a notice only. The path is
 * never taken at its word: the file there has to be a build a plugin pins, with the game code it
 * pins, exactly as a readable process's mapped program has to. Nothing of the process is opened.
 */
export function windowsGameOnCommandLine(
    pid: number,
    plugins: readonly PinnedSource[],
    { hashes, steamLibraries }: WindowsGameContext,
): NoticeGame | null {
    const [written] = processesOf(currentOs()).commandLine(pid);
    if (written === undefined) return null;
    /* a command line comes a character a byte; Wine writes it, accents and all, in UTF-8 */
    const program = Buffer.from(written, 'latin1').toString('utf8');
    const images = linuxPathsOf(program, steamLibraries).flatMap(exePath => {
        const pe = parsePeFile(exePath);
        return pe ? [{ exePath, pe }] : [];
    });
    if (images.length === 0) return null;
    const { plugin } = matchPeImages(images, plugins, {
        platforms: PLATFORMS,
        gameCode: exePath => gameCodeBeside(exePath, hashes),
    });
    return plugin ? { plugin } : null;
}
