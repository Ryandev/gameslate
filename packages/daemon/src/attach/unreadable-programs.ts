import { PLATFORMS, type Platform } from '@mabelguide/sources';

/* Wine's own ELF programs: the server and the preloaders every Wine process starts through. A
 * game's own process is one of these too, and is read through its mapped PE (matchMappedPe). */
const WINE_ELF = /^(?:wineserver|wine(?:64)?(?:-preloader)?)$/i;

/* A PE under a prefix's `drive_c/windows/` or a Wine build's own `lib/wine/` folder: `steam.exe`,
 * `explorer.exe` and the rest of what Wine and Proton start themselves (#35). */
const WINE_OWN_PE = /[/\\](?:drive_c[/\\]windows|lib(?:64)?[/\\]wine)[/\\]/i;

/* a file, or a folder on its way, that names Wine or Proton: a custom build's own names too */
const WINE_NAMED = /wine|proton/i;
const WINDOWS_FILE = /\.exe\b/i;

/**
 * Whether a program can have a Windows image mapped into it (OSPROC-22): Wine's own programs, a
 * file or folder that names Wine or Proton, a Windows file, or a program whose arguments name
 * one (Wine gives argv[0] as `Z:\\...\\game.exe`). Only then is its memory map worth reading; a
 * native program's is not. The arguments are asked only when its file says nothing.
 */
export function mayMapWindowsImages(exePath: string, args: () => readonly string[]): boolean {
    if (WINE_NAMED.test(exePath) || WINDOWS_FILE.test(exePath)) return true;
    return args().some(arg => WINDOWS_FILE.test(arg));
}

/** The platforms whose emulator a program is, by its base name: Wine gives `argv[0]` as
 * `Z:\...\xenia_canary.exe`, so both separators split (SETTINGS-532). */
export function platformsRunning(program: string, platforms: readonly Platform[]): Platform[] {
    const base = program.split(/[/\\]/).pop() ?? program;
    return platforms.filter(p => p.emulatorPrograms?.some(name => name.test(base)));
}

/** Whether a program is one a plugin's `program` pin must never take: Wine's own, or the
 * emulator of a platform (read only through that platform's view of its game, #35). */
export function isUnreadableProgram(
    exePath: string,
    platforms: readonly Platform[] = PLATFORMS,
): boolean {
    const baseName = exePath.split(/[/\\]/).pop() ?? exePath;
    if (WINE_OWN_PE.test(exePath) || WINE_ELF.test(baseName)) return true;
    return platformsRunning(baseName, platforms).length > 0;
}
