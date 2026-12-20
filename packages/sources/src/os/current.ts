import { linuxOs } from './linux/linux-os.js';
import type { Os } from './os.js';
import { windowsOsThrough } from './windows/windows-os.js';
import { guard } from '@gameslate/sdk';

/** What the OS needs from the program that starts it. */
export interface OsOptions {
    /** koffi's native file, beside the bundle in the Windows zip (WINMEM-09) */
    koffiPath?: string;
}

/** The OS for a Node platform name; throws for one GameSlate doesn't support (Linux and Windows
 * only, decided 2026-12-18: docs/plugin-architecture.md). */
export function osFor(platform: NodeJS.Platform, options: OsOptions = {}): Os {
    if (platform === 'linux') return linuxOs;
    if (platform === 'win32') return windowsOsThrough(options.koffiPath);
    throw new Error(`GameSlate supports Linux and Windows only, not ${platform}`);
}

let current: Os | null = null;

/** Picks this process's OS, once, with what it needs; the daemon does it at start. */
export function startOs(options: OsOptions): Os {
    guard(!current, 'the OS is already picked: startOs comes before currentOs');
    current = osFor(process.platform, options);
    return current;
}

/** The OS this process runs on, picked on first use when `startOs` hasn't been called. */
export function currentOs(): Os {
    current ??= osFor(process.platform);
    return current;
}
