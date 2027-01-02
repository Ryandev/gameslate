import { currentOs, processesOf } from '@mabelguide/sources';
import { mayMapWindowsImages } from './unreadable-programs.js';

/** The look's own gate for reading a program's memory map (OSPROC-22), asked of a program the look
 * is about to remember as nothing (OSPROC-21). A program that can't be asked is taken to be one that
 * can hold an image, so it is asked in full at each look. */
export function mayMapImagesOf(pid: number, exePath: string): boolean {
    try {
        const processes = processesOf(currentOs());
        return mayMapWindowsImages(exePath, () => processes.commandLine(pid));
    } catch {
        /* Recovered: a program that can't be asked is not remembered, so it is asked in full each look. */
        return true;
    }
}
