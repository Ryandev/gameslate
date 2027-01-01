import { RamNotFoundError, type ConsoleImage, type ConsoleMemory } from '@mabelguide/sources';
import type { OpenEmulator } from './emulator-access.js';

/* Where the game's RAM is in an open emulator: asked before any plugin is opened, because it runs
 * the platform's own search and none of the plugin's code (PLUGINLOAD-04). */

/** `found`: the game's RAM; `waiting`: still searching, or the game hasn't booted; `elsewhere`: the
 * emulator runs something else, which the named disc's player chose and so is quiet (WINMEM-05);
 * `failed`: the search broke, which the reader tells the player. */
export type RamLook =
    | { kind: 'found'; memory: ConsoleMemory }
    | { kind: 'waiting' }
    | { kind: 'elsewhere' }
    | { kind: 'failed'; error: unknown };

export function lookForRam(
    image: ConsoleImage,
    emulator: OpenEmulator,
    disc: string,
    pid: number,
): RamLook {
    try {
        const memory = image.attach(emulator, [disc], {
            memPath: `win32:${pid}`,
            readThroughMemory: true,
        });
        return memory ? { kind: 'found', memory } : { kind: 'waiting' };
    } catch (e) {
        if (e instanceof RamNotFoundError) return { kind: 'elsewhere' };
        /* Reported: handed back as `failed`, and the reader records it and tells the player */
        return { kind: 'failed', error: e };
    }
}
