import path from 'node:path';
import { isNeverRead } from '@mabelguide/sdk';
import { currentOs, isAppImage, PLATFORMS, processesOf, readElfBuildId } from '@mabelguide/sources';
import type { PinnedSource } from '../config/build-pins.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import { gameCodeBeside } from './game-code.js';
import { matchElfProgram, type NoticeGame } from './process-match.js';
import { readsProgram } from './program-readers.js';
import { isUnreadableProgram } from './unreadable-programs.js';

/*
 * A Linux game started without Mabel (SETTINGS-910 to 912, #1618), as the installed service sees it:
 * its command line and nothing else. For a notice only, never a way to read.
 */

/* Where the AppImage runtime mounts itself. The service has a /tmp of its own, so nothing in the
 * mount can be looked at: the name there has to be exactly the one a plugin declares. */
const APPIMAGE_MOUNT = /^\/tmp\/\.mount_[^/]+\//;
/* what an AppImage's file name may hold after the program's own: a version, then anything joined to
 * it (`-0.30.2-linux-x86_64.appimage`), as RPCS3's rule has it */
const APPIMAGE_REST = /^(?:[-_]v?\d[\w.-]*)?\.appimage$/i;

/* where a file name stops being the program's own: a version, a processor, or the AppImage's ending */
const AFTER_PROGRAM = /[-_.](?:v?\d|x86|amd64|i[36]86|aarch64|arm|linux|appimage$).*$/i;

/* The file is judged, never the name a plugin declares for it: as it stands, and by the program's own name */
const mayBeNamed = (file: string): boolean => {
    const name = path.basename(file);
    const program = name.replace(AFTER_PROGRAM, '');
    return [name, program].every(each => !isNeverRead(each) && !isUnreadableProgram(each));
};

/** Whether a wrapper whose own command line is `wrapper` was given `command` to run (SETTINGS-913): all
 * that follows its `--`, or the end of it, where Steam put a program of its own before the game. */
export function wasGiven(wrapper: readonly string[], command: readonly string[]): boolean {
    const dashes = wrapper.indexOf('--');
    if (dashes < 0 || command.length === 0) return false;
    return `\0${wrapper.slice(dashes + 1).join('\0')}`.endsWith(`\0${command.join('\0')}`);
}

/* The plugin whose program the AppImage `file` carries, by its name and the format's own mark */
function inAppImage(file: string, plugins: readonly PinnedSource[]): PinnedSource | undefined {
    const name = path.basename(file).toLowerCase();
    const plugin = plugins.find(
        source =>
            source.supportedBuildIds.size > 0 &&
            source.executableHints.some(
                hint =>
                    name.startsWith(hint.toLowerCase()) &&
                    APPIMAGE_REST.test(name.slice(hint.length)),
            ),
    );
    return plugin && isAppImage(file) ? plugin : undefined;
}

/**
 * The Linux game a process whose path was refused is running. Only the program itself, by its whole
 * path, counts, and only by a file name a plugin declares for its game: then a plain program's file
 * has to be a build the plugin pins, as a readable process's has to, and an AppImage (whose own build
 * id is its runtime's) has to be one.
 */
export function linuxGameOnCommandLine(
    pid: number,
    plugins: readonly PinnedSource[],
    hashes: ImageHashes,
): NoticeGame | null {
    const [written] = processesOf(currentOs()).commandLine(pid);
    if (written === undefined) return null;
    /* a command line comes a character a byte; a Linux path is UTF-8 */
    const program = Buffer.from(written, 'latin1').toString('utf8');
    if (!path.isAbsolute(program) || path.normalize(program) !== program) return null;
    if (!mayBeNamed(program)) return null;
    const plugin = pluginFor(program, plugins, hashes);
    return plugin ? { plugin } : null;
}

function pluginFor(
    program: string,
    plugins: readonly PinnedSource[],
    hashes: ImageHashes,
): PinnedSource | undefined {
    const name = path.basename(program);
    const declared = plugins.filter(source => readsProgram(source, name));
    if (APPIMAGE_MOUNT.test(program)) return declared[0];
    if (declared.length === 0) return inAppImage(program, plugins);
    return matchElfProgram(program, () => readElfBuildId(program), declared, {
        platforms: PLATFORMS,
        gameCode: exePath => gameCodeBeside(exePath, hashes),
    })?.plugin;
}
